"""Send a mail through the company webmail, scope ``mail:send`` (see ``opsflow.webmail``).

``POST /api/v1/mail/send``: ``{to: [{email, name}], cc: [...], subject, text | html}``.
"""

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from opsflow.api.auth import AuthenticatedConsumer, require_scope
from opsflow.webmail import MailError, OutgoingMail, Recipient, get_mail_client, text_to_html

router = APIRouter(prefix="/mail", tags=["Mail"])

Scope = Annotated[AuthenticatedConsumer, Depends(require_scope("mail:send"))]


class RecipientIn(BaseModel):
    email: str = Field(min_length=3, max_length=200, pattern=r"^[^@\s]+@[^@\s]+$")
    name: str = Field(default="", max_length=200)


class MailIn(BaseModel):
    to: list[RecipientIn] = Field(min_length=1, max_length=50)
    cc: list[RecipientIn] = Field(default_factory=list, max_length=50)
    subject: str = Field(min_length=1, max_length=300)
    text: str = Field(default="", max_length=100_000)
    html: str = Field(default="", max_length=500_000)


@router.post("/send", response_model=None)
async def send_mail(_: Scope, body: MailIn) -> dict[str, object] | JSONResponse:
    mail = OutgoingMail(
        to=[Recipient(r.email, r.name) for r in body.to],
        cc=[Recipient(r.email, r.name) for r in body.cc],
        subject=body.subject,
        html=body.html or text_to_html(body.text),
    )
    try:
        await asyncio.to_thread(get_mail_client().send, mail)
    except MailError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            media_type="application/problem+json",
            content={"type": f"https://opsflow.dev/errors/{exc.code.lower()}", "title": exc.message,
                     "status": exc.status_code, "detail": exc.message, "code": exc.code},
        )
    return {"sent": True, "to": [r.email for r in body.to], "cc": [r.email for r in body.cc]}
