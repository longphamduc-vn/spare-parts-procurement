"""FDM (Windchill) drawings of a Qcode, scope ``fdm:read`` (see ``opsflow.fdm``).

``GET /api/v1/fdm/drawings?qcode=``: the non-CAD drawings of a Qcode.
``GET /api/v1/fdm/drawings/file?drawing_oid=&fab_oid=&folder_path=``: the drawing's file (bytes).
"""

import asyncio
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse, Response

from opsflow.api.auth import AuthenticatedConsumer, require_scope
from opsflow.fdm import FdmError, get_fdm_client

router = APIRouter(prefix="/fdm", tags=["FDM drawings"])

Scope = Annotated[AuthenticatedConsumer, Depends(require_scope("fdm:read"))]


def _problem(exc: FdmError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        media_type="application/problem+json",
        content={"type": f"https://opsflow.dev/errors/{exc.code.lower()}", "title": exc.message,
                 "status": exc.status_code, "detail": exc.message, "code": exc.code},
    )


@router.get("/drawings", response_model=None)
async def fdm_drawings(_: Scope, qcode: Annotated[str, Query(min_length=3, max_length=50)]
                       ) -> dict[str, Any] | JSONResponse:
    try:
        drawings = await asyncio.to_thread(get_fdm_client().search, qcode.strip().upper())
    except FdmError as exc:
        return _problem(exc)
    return {"qcode": qcode.strip().upper(), "drawings": [d.as_dict() for d in drawings]}


@router.get("/drawings/file", response_model=None)
async def fdm_drawing_file(
    _: Scope,
    drawing_oid: Annotated[str, Query(min_length=1)],
    fab_oid: str = "",
    folder_path: str = "",
) -> Response:
    client = get_fdm_client()
    try:
        file = await asyncio.to_thread(client.fetch, drawing_oid, fab_oid or client.fab, folder_path)
    except FdmError as exc:
        return _problem(exc)
    return Response(content=file.content, media_type=file.content_type,
                    headers={"X-File-Name": file.file_name})
