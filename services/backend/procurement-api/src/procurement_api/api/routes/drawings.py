"""Drawing images of a Qcode (FDM / Windchill), see ``procurement_api.drawings``.

``GET /api/v1/items/{qcode}/drawings``: the Qcode's images, scraped from FDM the first time.
``POST /api/v1/items/{qcode}/drawings``: add a picture of one's own (base64 in JSON).
``DELETE /api/v1/items/{qcode}/drawings/{id}``: remove an uploaded picture.
``PUT /api/v1/items/{qcode}/drawings/{id}/hidden``: hide or show an image (ADMIN, LEC).
``GET /api/v1/drawings/{sha256}.webp?size=thumb|full``: an image file. Named by its content, so
it never changes: cached by the browser for a year, and usable in ``<img src>`` without a token.
"""

from __future__ import annotations

import base64
import binascii
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Query, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import drawings as svc
from procurement_api.api.auth import CurrentUser, require
from procurement_api.auth import permissions as perms
from procurement_api.auth.roles import role_of
from procurement_api.db import get_session
from procurement_api.errors import AppError
from procurement_api.models import DrawingImage, UserSession

router = APIRouter(prefix="/api/v1", tags=["Drawings"])

Db = Annotated[AsyncSession, Depends(get_session)]


Uploader = Annotated[UserSession, require("drawings.upload")]
Manager = Annotated[UserSession, require("drawings.manage")]
QcodePath = Annotated[str, Path(min_length=3, max_length=50, pattern=r"^[A-Za-z0-9_-]+$")]


class DrawingImageOut(BaseModel):
    id: int
    drawing_no: str
    sha256: str
    width: int
    height: int
    bytes: int
    url: str
    thumb_url: str
    #: "fdm" or "upload".
    source: str
    #: Hidden images are listed so that ADMIN / LEC can show them again; the web does not show them.
    hidden: bool
    uploaded_by: str
    created_at: datetime


def _image_out(r: DrawingImage) -> DrawingImageOut:
    base = "/api/v1/drawings"
    return DrawingImageOut(id=r.id, drawing_no=r.drawing_no, sha256=r.sha256, width=r.width,
                           height=r.height, bytes=r.bytes, url=f"{base}/{r.sha256}.webp",
                           thumb_url=f"{base}/{r.sha256}.webp?size=thumb", source=r.source,
                           hidden=r.hidden, uploaded_by=r.uploaded_by, created_at=r.created_at)


class QcodeDrawings(BaseModel):
    qcode: str
    images: list[DrawingImageOut]


@router.get("/items/{qcode}/drawings", summary="Drawings of a Q-code (FDM)", response_model=QcodeDrawings,
            responses={502: {"description": "FDM or ops-workflow error"},
                       503: {"description": "OPSFLOW_UNAVAILABLE"}})
async def qcode_drawings(
    request: Request, db: Db, _: CurrentUser,
    qcode: QcodePath,
    force: bool = Query(default=False, description="Bypass negative cache and retry FDM"),
) -> QcodeDrawings:
    rows = await svc.images_of(db, qcode, request.app.state.fdm, request.app.state.drawing_store, force=force)
    return QcodeDrawings(qcode=qcode.upper(), images=[_image_out(r) for r in rows])


class UploadIn(BaseModel):
    file_name: str = Field(default="", max_length=200)
    content_type: str = Field(default="", max_length=100)
    #: The file, base64 (at most 15 MB once decoded).
    data_base64: str = Field(min_length=1, max_length=(svc.MAX_UPLOAD_BYTES * 4) // 3 + 8)


@router.post("/items/{qcode}/drawings", summary="Add a picture to a Q-code", response_model=DrawingImageOut,
             responses={413: {"description": "UPLOAD_TOO_LARGE"},
                        422: {"description": "UPLOAD_EMPTY, UPLOAD_NOT_IMAGE, UPLOAD_BAD_DATA"}})
async def upload_drawing(request: Request, db: Db, user: Uploader, qcode: QcodePath,
                         body: UploadIn) -> DrawingImageOut:
    try:
        content = base64.b64decode(body.data_base64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise AppError("The file data is not valid base64.", code="UPLOAD_BAD_DATA", status_code=422) from exc
    row = await svc.add_upload(db, request.app.state.drawing_store, qcode, content, body.file_name,
                               body.content_type, user.employee_number)
    return _image_out(row)


@router.delete("/items/{qcode}/drawings/{image_id}", status_code=204, summary="Remove an uploaded picture",
               responses={403: {"description": "PERMISSION_DENIED"}, 404: {"description": "DRAWING_NOT_FOUND"},
                          409: {"description": "DRAWING_FROM_FDM"}})
async def remove_drawing(request: Request, db: Db, user: Uploader, qcode: QcodePath, image_id: int) -> None:
    info = await role_of(db, request.app.state.settings, user)
    can_manage = perms.scope_of(info.role, "drawings.manage", super_admin=info.is_super_admin, is_lead=info.is_lead) is not None
    await svc.remove_upload(db, qcode, image_id, user.employee_number, can_manage)


class HiddenIn(BaseModel):
    hidden: bool


@router.put("/items/{qcode}/drawings/{image_id}/hidden", summary="Hide or show an image",
            response_model=DrawingImageOut, responses={404: {"description": "DRAWING_NOT_FOUND"}})
async def hide_drawing(db: Db, _: Manager, qcode: QcodePath, image_id: int, body: HiddenIn) -> DrawingImageOut:
    return _image_out(await svc.set_hidden(db, qcode, image_id, body.hidden))


class ReorderIn(BaseModel):
    image_ids: list[int] = Field(min_length=1, max_length=200)


@router.put("/items/{qcode}/drawings/order", summary="Reorder drawings of a Q-code",
            response_model=QcodeDrawings)
async def reorder_drawings(db: Db, _: Uploader, qcode: QcodePath, body: ReorderIn) -> QcodeDrawings:
    rows = await svc.reorder(db, qcode, body.image_ids)
    return QcodeDrawings(qcode=qcode.upper(), images=[_image_out(r) for r in rows])


class ThumbsIn(BaseModel):
    codes: list[str] = Field(max_length=500)


class ThumbsOut(BaseModel):
    """Thumbnail path of each Q-code with a stored drawing; codes without one are left out."""
    thumbs: dict[str, str]


@router.post("/drawings/thumbs", summary="Thumbnails of stored drawings", response_model=ThumbsOut)
async def drawing_thumbs(db: Db, _: CurrentUser, body: ThumbsIn) -> ThumbsOut:
    """For a list (e.g. a page of the Q-code lookup): only images already kept, FDM is not asked."""
    found = await svc.stored_thumbs(db, body.codes)
    return ThumbsOut(thumbs={c: f"/api/v1/drawings/{sha}.webp?size=thumb" for c, sha in found.items()})


class ExportImagesIn(BaseModel):
    headers: list[str] = Field(min_length=1, max_length=40)
    rows: list[list[str]] = Field(max_length=500)
    codes: list[str] = Field(max_length=500)
    sheet_name: str = Field(default="Q-Codes", max_length=31)


@router.post("/drawings/export-xlsx", summary="Export rows with embedded stored thumbnails")
async def export_drawings_xlsx(request: Request, db: Db, _: CurrentUser, body: ExportImagesIn) -> Response:
    from procurement_api.drawings_export import build_xlsx_with_images

    found = await svc.stored_thumbs(db, body.codes)
    store = request.app.state.drawing_store
    paths: list[str | None] = []
    for code in body.codes:
        sha = found.get(code.strip().upper())
        if not sha:
            paths.append(None)
            continue
        full_p = store.path(sha, thumb=False)
        p = full_p if full_p.is_file() else store.path(sha, thumb=True)
        paths.append(str(p) if p.is_file() else None)
    data = build_xlsx_with_images(body.headers, body.rows, paths, body.sheet_name)
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="qcode_export_with_images.xlsx"'},
    )


@router.get("/drawings/{sha256}.webp", summary="Drawing image file", response_class=FileResponse,
            responses={404: {"description": "No such image"}})
async def drawing_file(
    request: Request,
    sha256: Annotated[str, Path(pattern=r"^[0-9a-f]{64}$")],
    size: Annotated[Literal["thumb", "full"], Query()] = "full",
) -> FileResponse:
    path = request.app.state.drawing_store.path(sha256, thumb=size == "thumb")
    if not path.is_file():
        raise AppError("No such image", code="NOT_FOUND", status_code=404)
    return FileResponse(path, media_type="image/webp",
                        headers={"Cache-Control": "public, max-age=31536000, immutable"})
