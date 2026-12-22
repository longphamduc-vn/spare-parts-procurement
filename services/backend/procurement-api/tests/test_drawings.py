import asyncio
import io
from pathlib import Path

import httpx
from PIL import Image

from procurement_api import drawings
from procurement_api.db import create_engine, create_sessionmaker


def png(color: str, size: tuple[int, int] = (3000, 2000)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, "PNG")
    return out.getvalue()


class FakeOpsflow:
    def __init__(self) -> None:
        self.searches = 0
        self.files = {"OID1": png("red"), "OID2": png("red"), "OID3": b"not an image" * 20}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        assert request.headers["X-API-Key"] == "k"
        if request.url.path == "/api/v1/fdm/drawings":
            self.searches += 1
            if request.url.params["qcode"] == "QCNONE":
                return httpx.Response(200, json={"drawings": []})
            return httpx.Response(200, json={"drawings": [
                {"drawing_no": f"D{i}", "drawing_oid": f"OID{i}", "fab_oid": "10001",
                 "folder_path": "/x"} for i in (1, 2, 3)]})
        body = self.files[request.url.params["drawing_oid"]]
        return httpx.Response(200, content=body, headers={"content-type": "image/png"})


def test_scraped_once_converted_to_webp_and_deduplicated(migrated: str, tmp_path: Path) -> None:
    fake = FakeOpsflow()
    fdm = drawings.OpsflowFdm("http://engine", "k", transport=httpx.MockTransport(fake))
    store = drawings.DrawingStore(tmp_path / "drawings")

    async def run() -> None:
        engine = create_engine(migrated)
        async with create_sessionmaker(engine)() as db:
            rows = await drawings.images_of(db, "qcab73694", fdm, store)
            assert [r.drawing_no for r in rows] == ["D1", "D2"]  # D3 is not a picture
            assert rows[0].sha256 == rows[1].sha256  # same picture, one file
            assert max(rows[0].width, rows[0].height) == drawings.FULL_SIZE
            full = store.path(rows[0].sha256)
            thumb = store.path(rows[0].sha256, thumb=True)
            assert full.read_bytes()[8:12] == b"WEBP" and thumb.stat().st_size < full.stat().st_size
            assert len(list((tmp_path / "drawings").rglob("*.webp"))) == 2

            again = await drawings.images_of(db, "QCAB73694", fdm, store)
            assert len(again) == 2 and fake.searches == 1  # never scraped again

            assert await drawings.images_of(db, "QCNONE", fdm, store) == []
            await drawings.images_of(db, "QCNONE", fdm, store)
            assert fake.searches == 2  # negative cache skips repeat FDM lookup
            await drawings.images_of(db, "QCNONE", fdm, store, force=True)
            assert fake.searches == 3  # force=True bypasses negative cache

            # A page of the lookup: the first stored thumbnail of each code, FDM not asked.
            thumbs = await drawings.stored_thumbs(db, ["qcab73694", "QCNONE", "QCOTHER", " "])
            assert thumbs == {"QCAB73694": rows[0].sha256} and fake.searches == 3
            assert await drawings.stored_thumbs(db, []) == {}
        await engine.dispose()

    asyncio.run(run())


def test_uploads_come_first_and_fdm_is_still_scraped(migrated: str, tmp_path: Path) -> None:
    fake = FakeOpsflow()
    fdm = drawings.OpsflowFdm("http://engine", "k", transport=httpx.MockTransport(fake))
    store = drawings.DrawingStore(tmp_path / "drawings")

    async def run() -> None:
        engine = create_engine(migrated)
        async with create_sessionmaker(engine)() as db:
            up = await drawings.add_upload(db, store, "qcab73694", png("blue", (800, 600)), "photo.jpg",
                                           "image/png", "alice01")
            assert (up.source, up.drawing_no, up.uploaded_by, up.hidden) == ("upload", "photo", "alice01", False)
            again = await drawings.add_upload(db, store, "QCAB73694", png("blue", (800, 600)), "x.png", "", "bob")
            assert again.id == up.id  # the same picture is kept once

            rows = await drawings.images_of(db, "QCAB73694", fdm, store)
            assert [r.source for r in rows] == ["upload", "fdm", "fdm"]  # an upload does not stop the scrape
            assert fake.searches == 1

            hidden = await drawings.set_hidden(db, "QCAB73694", rows[1].id, True)
            assert hidden.hidden
            thumbs = await drawings.stored_thumbs(db, ["QCAB73694"])
            assert thumbs == {"QCAB73694": up.sha256}  # uploads first, hidden images never

            try:
                await drawings.remove_upload(db, "QCAB73694", rows[1].id, "alice01", True)
                raise AssertionError("an FDM image is hidden, not removed")
            except drawings.AppError as exc:
                assert exc.code == "DRAWING_FROM_FDM"
            try:
                await drawings.remove_upload(db, "QCAB73694", up.id, "bob", False)
                raise AssertionError("only the uploader or a manager removes it")
            except drawings.AppError as exc:
                assert exc.code == "PERMISSION_DENIED"
            await drawings.remove_upload(db, "QCAB73694", up.id, "ALICE01", False)
            assert [r.source for r in await drawings.images_of(db, "QCAB73694", fdm, store)] == ["fdm", "fdm"]

            for bad, code in ((b"", "UPLOAD_EMPTY"), (b"hello" * 10, "UPLOAD_NOT_IMAGE")):
                try:
                    await drawings.add_upload(db, store, "QCX001", bad, "f.txt", "text/plain", "alice01")
                    raise AssertionError(code)
                except drawings.AppError as exc:
                    assert exc.code == code
        await engine.dispose()

    asyncio.run(run())


def test_fdm_down_still_shows_uploads(migrated: str, tmp_path: Path) -> None:
    def down(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down")

    fdm = drawings.OpsflowFdm("http://engine", "k", transport=httpx.MockTransport(down))
    store = drawings.DrawingStore(tmp_path / "drawings")

    async def run() -> None:
        engine = create_engine(migrated)
        async with create_sessionmaker(engine)() as db:
            try:
                await drawings.images_of(db, "QCDOWN01", fdm, store)
                raise AssertionError("nothing stored: the FDM error is shown")
            except drawings.AppError as exc:
                assert exc.code == "OPSFLOW_UNAVAILABLE"
            await drawings.add_upload(db, store, "QCDOWN01", png("green", (400, 300)), "a.png", "", "alice01")
            rows = await drawings.images_of(db, "QCDOWN01", fdm, store)
            assert [r.source for r in rows] == ["upload"]
        await engine.dispose()

    asyncio.run(run())
