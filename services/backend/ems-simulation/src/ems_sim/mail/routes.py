"""Simulated company webmail endpoints matching opsflow.webmail.

Settings for local testing (in .env):
    MAIL_BASE_URL=http://127.0.0.1:9000
    MAIL_LOGIN_PATH=/mail/login
    MAIL_SEND_PATH=/mail/send
    MAIL_ALLOWED_DOMAINS=example.com

Inspect sent emails anytime at: GET http://127.0.0.1:9000/mail/outbox
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse

LOGIN_PATH = "/mail/login"
SEND_PATH = "/mail/send"
OUTBOX_PATH = "/mail/outbox"
MAX_OUTBOX = 200

mail_router = APIRouter(tags=["Simulated Mail"])

_outbox: list[dict[str, Any]] = []


@mail_router.get(LOGIN_PATH, response_class=HTMLResponse)
async def mail_login() -> HTMLResponse:
    return HTMLResponse("<html><head><title>Simulated Webmail</title></head><body>OK</body></html>")


@mail_router.post(SEND_PATH, response_class=PlainTextResponse)
async def mail_send(request: Request) -> PlainTextResponse:
    form = await request.form()
    mail_id = f"sim-{uuid.uuid4().hex[:8]}"
    entry: dict[str, Any] = {
        "id": mail_id,
        "to": str(form.get("to", "")),
        "subject": str(form.get("subject", "")),
        "body": str(form.get("body", "")),
        "sent_at": datetime.now(UTC).isoformat(),
    }
    _outbox.insert(0, entry)
    if len(_outbox) > MAX_OUTBOX:
        del _outbox[MAX_OUTBOX:]
    return PlainTextResponse(f"<result>OK {mail_id}</result>")


@mail_router.get(OUTBOX_PATH, response_class=JSONResponse)
async def mail_outbox() -> JSONResponse:
    return JSONResponse({"count": len(_outbox), "items": _outbox})


@mail_router.delete(OUTBOX_PATH, response_class=JSONResponse)
async def clear_mail_outbox() -> JSONResponse:
    _outbox.clear()
    return JSONResponse({"cleared": True})
