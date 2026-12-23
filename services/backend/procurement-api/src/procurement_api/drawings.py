"""Drawing images of a Qcode: scraped once from FDM through ops-workflow, kept as light WebP files.

* A Qcode with stored images is answered from the store; FDM is never asked again.
* A Qcode without images: ops-workflow lists its non-CAD drawings (``/api/v1/fdm/drawings``) and
  hands each file (``/api/v1/fdm/drawings/file``); each is converted to WebP (full: longest side
  1600 px, quality 80; thumbnail: 240 px, quality 70) and stored. The original is not kept.
* Nothing found or every fetch failed: cached briefly in ``drawing_miss`` (``EMPTY_CACHE_HOURS``) so
  opening the same code does not spam FDM; pass ``force=True`` to retry immediately.
* Users add pictures of their own (``add_upload``, same conversion), may remove an upload
  (``remove_upload``: the uploader, or ``drawings.manage``) and hide or show any image
  (``set_hidden``, ``drawings.manage``): hiding an FDM image is how an upload replaces it.
  Uploads come first in the list; hidden images are listed with ``hidden`` and not shown.

PDF drawings need PyMuPDF (``pip install pymupdf``): page 1 is rendered. Other files Pillow
cannot open are skipped.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Any

import httpx
from ems_auth import calls
from sqlalchemy import case, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.errors import AppError, ForbiddenError, NotFoundError
from procurement_api.models import DrawingImage, DrawingMiss

logger = logging.getLogger(__name__)

FULL_SIZE, FULL_QUALITY = 1600, 80
THUMB_SIZE, THUMB_QUALITY = 240, 70
#: Largest file a user may upload.
MAX_UPLOAD_BYTES = 15 * 1024 * 1024
#: Hours to wait before re-checking FDM for a Q-code that had no usable drawings.
EMPTY_CACHE_HOURS = 24
# Large scans: refuse decompression bombs above this many pixels.
if TYPE_CHECKING:
    from PIL import Image


def _pil() -> Any:  # the PIL.Image module
    """Pillow, imported on first use: procurement-api starts without it (only drawings need it)."""
    try:
        from PIL import Image as pil_image
    except ImportError as exc:
        raise AppError(
            "Drawing images need Pillow: run  pip install -e .  in services/backend/procurement-api "
            "(or run.ps1 setup), then restart.",
            code="DRAWINGS_UNAVAILABLE", status_code=503,
        ) from exc
    pil_image.MAX_IMAGE_PIXELS = 200_000_000
    return pil_image


@dataclass(frozen=True)
class Converted:
    sha256: str
    full: bytes
    thumb: bytes
    width: int
    height: int


def _open(content: bytes, content_type: str) -> Image.Image | None:
    pil = _pil()  # outside the try below: a missing Pillow must not look like "not an image"
    if content[:4] == b"%PDF" or "pdf" in content_type:
        try:
            import fitz  # type: ignore[import-not-found,import-untyped,unused-ignore]
        except ImportError:
            logger.warning("PDF drawing skipped: PyMuPDF (pymupdf) is not installed")
            return None
        with fitz.open(stream=content, filetype="pdf") as doc:
            if doc.page_count == 0:
                return None
            pix = doc[0].get_pixmap(dpi=150)
            page: Image.Image = pil.open(io.BytesIO(pix.tobytes("png")))
            return page
    try:
        img: Image.Image = pil.open(io.BytesIO(content))
        img.load()
        return img
    except Exception:  # not an image Pillow knows
        return None


def _webp(img: Image.Image, size: int, quality: int) -> bytes:
    copy = img.copy()
    copy.thumbnail((size, size), _pil().Resampling.LANCZOS)
    out = io.BytesIO()
    copy.save(out, "WEBP", quality=quality, method=6)
    return out.getvalue()


def convert(content: bytes, content_type: str = "") -> Converted | None:
    """The file as full-size and thumbnail WebP, or None when it is not a picture."""
    img = _open(content, content_type)
    if img is None:
        return None
    if img.mode not in ("RGB", "RGBA", "L"):
        img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
    full = _webp(img, FULL_SIZE, FULL_QUALITY)
    thumb = _webp(img, THUMB_SIZE, THUMB_QUALITY)
    w, h = _pil().open(io.BytesIO(full)).size
    return Converted(hashlib.sha256(full).hexdigest(), full, thumb, w, h)


class DrawingStore:
    """WebP files under ``root``, content-addressed."""

    def __init__(self, root: str | Path) -> None:
        self.root = Path(root)

    def path(self, sha: str, thumb: bool = False) -> Path:
        return self.root / sha[:2] / f"{sha}{'_t' if thumb else ''}.webp"

    def save(self, c: Converted) -> None:
        for data, thumb in ((c.full, False), (c.thumb, True)):
            p = self.path(c.sha256, thumb)
            if p.exists():
                continue
            p.parent.mkdir(parents=True, exist_ok=True)
            tmp = p.with_suffix(".tmp")
            tmp.write_bytes(data)
            tmp.replace(p)


class OpsflowFdm:
    """FDM through ops-workflow (scope ``fdm:read``)."""

    def __init__(self, base_url: str, api_key: str, *, timeout_seconds: float = 90.0,
                 transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._timeout = timeout_seconds
        self._transport = transport
        self._http: httpx.AsyncClient | None = None
        self._http_loop: asyncio.AbstractEventLoop | None = None

    async def _shared_client(self) -> httpx.AsyncClient:
        loop = asyncio.get_running_loop()
        if self._http is None or self._http.is_closed or self._http_loop is not loop:
            self._http = httpx.AsyncClient(
                base_url=self.base_url,
                timeout=self._timeout,
                headers={"X-API-Key": self._api_key},
                transport=self._transport,
            )
            self._http_loop = loop
        return self._http

    async def aclose(self) -> None:
        if self._http is not None and not self._http.is_closed:
            await self._http.aclose()
        self._http = None
        self._http_loop = None

    async def _get(self, path: str, step: str, params: dict[str, str]) -> httpx.Response:
        since = calls.started()
        try:
            client = await self._shared_client()
            resp = await client.get(path, params=params)
        except httpx.HTTPError as exc:
            calls.record("ops_workflow", step, ok=False, since=since, error=type(exc).__name__)
            raise AppError(f"ops-workflow is not reachable at {self.base_url}",
                           code="OPSFLOW_UNAVAILABLE", status_code=503) from exc
        calls.record("ops_workflow", step, ok=resp.status_code < 400, since=since,
                     status=resp.status_code)
        if resp.status_code in (401, 403):
            raise AppError("ops-workflow refused procurement-api's key (needs scope fdm:read)",
                           code="OPSFLOW_FORBIDDEN", status_code=502)
        return resp

    async def drawings(self, qcode: str) -> list[dict[str, Any]]:
        resp = await self._get("/api/v1/fdm/drawings", "fdm_drawings", {"qcode": qcode})
        if resp.status_code >= 400:
            body = resp.json() if "json" in resp.headers.get("content-type", "") else {}
            raise AppError(body.get("detail") or f"FDM search failed (HTTP {resp.status_code})",
                           code=body.get("code") or "FDM_ERROR", status_code=502)
        return list(resp.json().get("drawings") or [])

    async def file(self, d: dict[str, Any]) -> tuple[bytes, str] | None:
        resp = await self._get("/api/v1/fdm/drawings/file", "fdm_drawing_file", {
            "drawing_oid": str(d.get("drawing_oid", "")), "fab_oid": str(d.get("fab_oid", "")),
            "folder_path": str(d.get("folder_path", "")),
        })
        if resp.status_code >= 400:
            logger.warning("FDM file of %s failed: HTTP %s", d.get("drawing_no"), resp.status_code)
            return None
        return resp.content, resp.headers.get("content-type", "")


_locks: dict[str, asyncio.Lock] = {}


async def _is_recently_empty(db: AsyncSession, qcode: str) -> bool:
    miss = await db.get(DrawingMiss, qcode)
    if miss is None:
        return False
    checked = miss.checked_at if miss.checked_at.tzinfo is not None else miss.checked_at.replace(tzinfo=UTC)
    return (datetime.now(UTC) - checked) < timedelta(hours=EMPTY_CACHE_HOURS)


async def _set_miss(db: AsyncSession, qcode: str) -> None:
    now = datetime.now(UTC)
    miss = await db.get(DrawingMiss, qcode)
    if miss is None:
        db.add(DrawingMiss(qcode=qcode, checked_at=now))
    else:
        miss.checked_at = now


async def _clear_miss(db: AsyncSession, qcode: str) -> None:
    miss = await db.get(DrawingMiss, qcode)
    if miss is not None:
        await db.delete(miss)


async def images_of(db: AsyncSession, qcode: str, fdm: OpsflowFdm,
                    store: DrawingStore, *, force: bool = False) -> list[DrawingImage]:
    """The stored images of a Qcode, scraping FDM the first time (with negative cache for misses)."""
    qcode = qcode.strip().upper()

    async def stored() -> list[DrawingImage]:
        return await _stored(db, qcode)

    def scraped(rows: list[DrawingImage]) -> bool:
        return any(r.source == "fdm" for r in rows)

    found = await stored()
    if scraped(found):
        return found
    if not force and await _is_recently_empty(db, qcode):
        return found
    lock = _locks.setdefault(qcode, asyncio.Lock())
    async with lock:
        found = await stored()  # another request may have scraped it meanwhile
        if scraped(found):
            return found
        if not force and await _is_recently_empty(db, qcode):
            return found
        try:
            listed = await fdm.drawings(qcode)
        except AppError:
            if found:  # FDM is down, but the user's own pictures can still be shown
                logger.warning("FDM search of %s failed; showing the uploads only", qcode)
                _locks.pop(qcode, None)
                return found
            raise
        added = 0
        for d in listed:
            image = await _fetch_drawing(qcode, d, fdm, store)
            if image is not None:
                db.add(image)
                added += 1
        if added == 0:
            await _set_miss(db, qcode)
        else:
            await _clear_miss(db, qcode)
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
        _locks.pop(qcode, None)
        return await stored()


async def _fetch_drawing(qcode: str, d: dict[str, Any], fdm: OpsflowFdm, store: DrawingStore) -> DrawingImage | None:
    """One listed FDM drawing, downloaded, converted and stored; None when it has no usable file."""
    got = await fdm.file(d)
    if got is None:
        return None
    c = await asyncio.to_thread(convert, *got)
    if c is None:
        return None
    await asyncio.to_thread(store.save, c)
    return DrawingImage(qcode=qcode, drawing_no=str(d.get("drawing_no", ""))[:100],
                        drawing_oid=str(d.get("drawing_oid", ""))[:100], sha256=c.sha256,
                        width=c.width, height=c.height, bytes=len(c.full),
                        thumb_bytes=len(c.thumb))


async def _stored(db: AsyncSession, qcode: str) -> list[DrawingImage]:
    uploads_first = case((DrawingImage.source == "upload", 0), else_=1)
    rows = await db.scalars(select(DrawingImage).where(DrawingImage.qcode == qcode)
                            .order_by(DrawingImage.sort_order, uploads_first, DrawingImage.drawing_no, DrawingImage.id))
    return list(rows)


async def add_upload(db: AsyncSession, store: DrawingStore, qcode: str, content: bytes,
                     file_name: str, content_type: str, uploaded_by: str) -> DrawingImage:
    """A user's picture of a Qcode, converted like an FDM drawing; the same picture twice is kept once."""
    qcode = qcode.strip().upper()
    if not content:
        raise AppError("The file is empty.", code="UPLOAD_EMPTY", status_code=422)
    if len(content) > MAX_UPLOAD_BYTES:
        raise AppError(f"The file is larger than {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.",
                       code="UPLOAD_TOO_LARGE", status_code=413)
    c = await asyncio.to_thread(convert, content, content_type)
    if c is None:
        raise AppError("The file is not a picture (JPG, PNG, WebP, GIF, BMP, TIFF or PDF).",
                       code="UPLOAD_NOT_IMAGE", status_code=422)
    oid = f"upload:{c.sha256}"
    existing = await db.scalar(select(DrawingImage).where(DrawingImage.qcode == qcode,
                                                          DrawingImage.drawing_oid == oid))
    if existing is not None:
        if existing.hidden:
            existing.hidden = False
            await db.commit()
        return existing
    await asyncio.to_thread(store.save, c)
    name = Path(file_name).stem.strip() or "upload"
    row = DrawingImage(qcode=qcode, drawing_no=name[:100], drawing_oid=oid, sha256=c.sha256,
                       width=c.width, height=c.height, bytes=len(c.full), thumb_bytes=len(c.thumb),
                       source="upload", uploaded_by=uploaded_by[:100])
    db.add(row)
    await db.commit()
    return row


async def _image(db: AsyncSession, qcode: str, image_id: int) -> DrawingImage:
    row = await db.get(DrawingImage, image_id)
    if row is None or row.qcode != qcode.strip().upper():
        raise NotFoundError(f"No image {image_id} for {qcode}.", code="DRAWING_NOT_FOUND")
    return row


async def remove_upload(db: AsyncSession, qcode: str, image_id: int, user: str, can_manage: bool) -> None:
    """Remove an uploaded picture (the file stays: another Qcode may share it)."""
    row = await _image(db, qcode, image_id)
    if row.source != "upload":
        raise AppError("FDM images are hidden, not removed.", code="DRAWING_FROM_FDM", status_code=409)
    if not can_manage and row.uploaded_by.lower() != user.lower():
        raise ForbiddenError("Only the uploader or an admin / LEC removes this picture.",
                             code="PERMISSION_DENIED")
    await db.delete(row)
    await db.commit()


async def set_hidden(db: AsyncSession, qcode: str, image_id: int, hidden: bool) -> DrawingImage:
    row = await _image(db, qcode, image_id)
    row.hidden = hidden
    await db.commit()
    return row


async def reorder(db: AsyncSession, qcode: str, image_ids: list[int]) -> list[DrawingImage]:
    """Save a custom thumbnail order for a Qcode; omitted images keep their relative order at the end."""
    qcode = qcode.strip().upper()
    rows = await _stored(db, qcode)
    by_id = {r.id: r for r in rows}
    seen: set[int] = set()
    ordered: list[DrawingImage] = []
    for image_id in image_ids:
        row = by_id.get(image_id)
        if row is not None and image_id not in seen:
            ordered.append(row)
            seen.add(image_id)
    for row in rows:
        if row.id not in seen:
            ordered.append(row)
    for idx, row in enumerate(ordered):
        row.sort_order = idx
    await db.commit()
    return await _stored(db, qcode)


async def stored_thumbs(db: AsyncSession, qcodes: list[str]) -> dict[str, str]:
    """SHA-256 of the first stored image of each Qcode that has one (no FDM call)."""
    codes = sorted({c.strip().upper() for c in qcodes if c.strip()})
    if not codes:
        return {}
    rows = await db.execute(select(DrawingImage.qcode, DrawingImage.sha256)
                            .where(DrawingImage.qcode.in_(codes), DrawingImage.hidden.is_(False))
                            .order_by(DrawingImage.qcode,
                                      DrawingImage.sort_order,
                                      case((DrawingImage.source == "upload", 0), else_=1),
                                      DrawingImage.drawing_no, DrawingImage.id))
    out: dict[str, str] = {}
    for qcode, sha in rows:
        out.setdefault(qcode, sha)
    return out
