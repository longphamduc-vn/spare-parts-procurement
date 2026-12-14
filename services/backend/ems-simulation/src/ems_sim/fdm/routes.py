"""Simulated FDM (Windchill PLM): the drawings of a Q-code, behind the simulated SSO.

Answers the steps of ops-workflow's FDM client (``opsflow.fdm``) the way FDM does:

1. ``GET  MAIN_PATH``    - the FDM start page (where the SSO token exchange returns).
2. ``POST SEARCH_PATH``  - form ``qcode`` ... -> JSON ``drawings`` (CAD rows included).
3. ``GET  DETAIL_PATH``  - the drawing's detail page with its ``viewContent`` link.
4. ``GET  VIEW_PREFIX/<oid>/<file>`` - the file (a PNG drawing sheet).
Without the SSO session cookie each of them answers the SSO login page, as WebSEAL does.

``QCODE_PAGE?qcode=`` is the page the items' ``fdmUrl`` opens in a browser (no session needed here).
Which drawings a Q-code has is derived from its code (some have none, some also have a CAD file);
the demo page can set the number of drawings of a Q-code until restart.
"""

from __future__ import annotations

import hashlib
from html import escape
from typing import Any
from urllib.parse import parse_qs, quote

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
from pydantic import BaseModel, Field

from ems_sim.config import settings
from ems_sim.database.repository import SimulationRepository
from ems_sim.fdm.png import drawing_png
from ems_sim.sso.routes import _login_page
from ems_sim.sso.state import SESSION_COOKIE, sso_state

MAIN_PATH = "/fdm/app/"
SEARCH_PATH = "/fdm/drawing/search"
DETAIL_PATH = "/fdm/drawing/detail"
VIEW_PREFIX = "/fdm/content/viewContent"
QCODE_PAGE = "/fdm/drawing/qcode"
PREVIEW_PREFIX = "/fdm-sim/preview"
OID_PREFIX = "VR:wt.doc.WTDocument:SIM-"
MAX_DRAWINGS = 6
TYPES = ("Drawing", "Specification", "Assembly Drawing")
# Number of drawings by the code's hash: about one Q-code in five has none.
DEFAULT_COUNTS = (0, 1, 1, 2, 3)

fdm_router = APIRouter(tags=["Simulated FDM"])
# Q-code -> number of drawings, set on the demo page (until restart).
count_overrides: dict[str, int] = {}


def _h(code: str, salt: str) -> int:
    return int(hashlib.sha256(f"{code}:{salt}".encode()).hexdigest()[:8], 16)


def qcode_page_url(qcode: str) -> str:
    """The ``fdmUrl`` of an item: its drawings page on the simulated FDM."""
    return f"{settings.public_url.rstrip('/')}{QCODE_PAGE}?qcode={quote(qcode)}"


def drawings_of(qcode: str, title: str) -> list[dict[str, str]]:
    """The search rows of a Q-code, as the simulated FDM answers them (latest versions)."""
    code = qcode.upper()
    count = count_overrides.get(code, DEFAULT_COUNTS[_h(code, "n") % len(DEFAULT_COUNTS)])
    rows = []
    for i in range(1, count + 1):
        type_name = TYPES[0] if i == 1 else TYPES[_h(code, f"t{i}") % len(TYPES)]
        drawing_no = f"D{code[1:]}-{i:02d}"
        rows.append({
            "no": drawing_no, "name": f"{title} {type_name}".strip(),
            "id": f"{OID_PREFIX}{code}-{i}", "fab": settings.fdm_fab,
            "folder": f"/Default/S1/{code[:4]}", "file": f"{drawing_no}.png",
            "type": type_name, "version": "A.1", "qcode": code,
        })
    if count and _h(code, "cad") % 4 == 0:  # a CAD file too: the client skips it
        rows.append({
            "no": f"C{code[1:]}-01", "name": f"{title} 3D", "id":
            f"VR:wt.epm.EPMDocument:SIM-{code}-1", "fab": settings.fdm_fab,
            "folder": f"/Default/S1/{code[:4]}", "file": f"C{code[1:]}-01.stp",
            "type": "CAD", "version": "A.1", "qcode": code,
        })
    return rows


def _parse_oid(oid: str) -> tuple[str, int] | None:
    """(Q-code, sheet) of a simulated drawing oid."""
    if not oid.startswith(OID_PREFIX):
        return None
    code, _, sheet = oid[len(OID_PREFIX):].rpartition("-")
    return (code, int(sheet)) if code and sheet.isdigit() else None


async def _title(request: Request, qcode: str) -> str | None:
    """The part name of a Q-code (its description before ``**``), None when the item is unknown."""
    async with request.app.state.session_factory() as s:
        items = await SimulationRepository(s).get_items([qcode])
    if not items:
        return None
    return (items[0].description or qcode).split(" **", 1)[0].strip() or qcode


def _signed_in(request: Request) -> bool:
    return sso_state.user_of(request.cookies.get(SESSION_COOKIE)) is not None


async def _png(request: Request, oid: str) -> Response:
    parsed = _parse_oid(oid)
    title = await _title(request, parsed[0]) if parsed else None
    if not parsed or title is None or parsed[1] > len(drawings_of(parsed[0], title)):
        raise HTTPException(404, "No such drawing")
    code, sheet = parsed
    rows = drawings_of(code, title)
    content = drawing_png(code, rows[sheet - 1]["no"], title, sheet, _h(code, f"v{sheet}"), len(rows))
    return Response(content, media_type="image/png")


# --- what ops-workflow's FDM client calls ---------------------------------------------------


@fdm_router.get(MAIN_PATH, include_in_schema=False)
async def main_page(request: Request) -> HTMLResponse:
    if not _signed_in(request):
        return _login_page()
    return HTMLResponse("<!DOCTYPE html><html><head><title>FDM</title></head>"
                        "<body>FDM (simulated)</body></html>")


@fdm_router.post(SEARCH_PATH, include_in_schema=False)
async def search(request: Request) -> Response:
    if not _signed_in(request):
        return _login_page()
    form = parse_qs((await request.body()).decode("utf-8", errors="replace"))
    code = (form.get("qcode") or [""])[0].strip().upper()
    title = await _title(request, code) if code else None
    rows = drawings_of(code, title) if title is not None else []
    return JSONResponse({"drawings": rows, "totalCount": len(rows)})


@fdm_router.get(DETAIL_PATH, include_in_schema=False)
async def detail(request: Request, id: str = "", fab: str = "",  # noqa: A002 - the query names
                 folder: str = "") -> HTMLResponse:
    if not _signed_in(request):
        return _login_page()
    parsed = _parse_oid(id)
    title = await _title(request, parsed[0]) if parsed else None
    if not parsed or title is None or parsed[1] > len(drawings_of(parsed[0], title)):
        return HTMLResponse("<html><body>No drawing</body></html>", status_code=404)
    row = drawings_of(parsed[0], title)[parsed[1] - 1]
    link = f"{VIEW_PREFIX}/{quote(id, safe=':')}/{quote(row['file'])}"
    return HTMLResponse(
        "<!DOCTYPE html><html><head><title>Drawing detail</title></head><body>"
        f"<h3>{escape(row['no'])} {escape(row['name'])}</h3>"
        f'<a href="{escape(link)}">{escape(row["file"])}</a></body></html>'
    )


@fdm_router.get(VIEW_PREFIX + "/{oid}/{file_name}", include_in_schema=False)
async def view_content(oid: str, file_name: str, request: Request) -> Response:
    if not _signed_in(request):
        return _login_page()
    return await _png(request, oid)


# --- for a browser and the demo page (no SSO session in the simulation) ---------------------


@fdm_router.get(PREVIEW_PREFIX + "/{oid}.png", include_in_schema=False)
async def preview(oid: str, request: Request) -> Response:
    return await _png(request, oid)


@fdm_router.get(QCODE_PAGE, include_in_schema=False)
async def qcode_page(request: Request, qcode: str = "", oid: str = "") -> HTMLResponse:
    code = qcode.strip().upper()
    title = await _title(request, code) if code else None
    rows = [r for r in drawings_of(code, title) if r["type"] != "CAD"] if title else []
    body = "".join(
        f'<figure><img src="{PREVIEW_PREFIX}/{quote(r["id"], safe=":")}.png" '
        f'alt="{escape(r["no"])}"><figcaption>{escape(r["no"])} · '
        f'{escape(r["type"])}</figcaption></figure>' for r in rows
    ) or "<p>No drawing for this Q-code.</p>"
    return HTMLResponse(
        "<!DOCTYPE html><html><head><meta charset='utf-8'><title>FDM drawings (simulated)</title>"
        "<style>body{font-family:sans-serif;margin:20px}img{max-width:100%;border:1px solid #ccc}"
        "figure{margin:0 0 24px}</style></head><body>"
        f"<h2>{escape(code or '-')} {escape(title or '')}</h2>{body}</body></html>"
    )


class DrawingCountIn(BaseModel):
    count: int = Field(ge=0, le=MAX_DRAWINGS)


@fdm_router.get("/admin/demo/fdm", tags=["Demo"])
async def demo_fdm(request: Request, qcode: str) -> dict[str, Any]:
    code = qcode.strip().upper()
    title = await _title(request, code)
    if title is None:
        raise HTTPException(404, f"No item '{code}'")
    rows = drawings_of(code, title)
    for r in rows:
        if r["type"] != "CAD":
            r["preview"] = f"{PREVIEW_PREFIX}/{quote(r['id'], safe=':')}.png"
    return {"qcode": code, "title": title, "overridden": code in count_overrides,
            "page": qcode_page_url(code), "drawings": rows}


@fdm_router.put("/admin/demo/fdm/{qcode}", tags=["Demo"])
async def set_drawing_count(qcode: str, body: DrawingCountIn, request: Request) -> dict[str, Any]:
    count_overrides[qcode.strip().upper()] = body.count
    return await demo_fdm(request, qcode)


@fdm_router.delete("/admin/demo/fdm/{qcode}", tags=["Demo"])
async def clear_drawing_count(qcode: str, request: Request) -> dict[str, Any]:
    count_overrides.pop(qcode.strip().upper(), None)
    return await demo_fdm(request, qcode)
