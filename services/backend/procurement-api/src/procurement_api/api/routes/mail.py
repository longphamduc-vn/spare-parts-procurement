"""Send a mail through the company webmail (via ops-workflow, see ``procurement_api.mailer``).

``POST /api/v1/mail/send``: the list mails of the LEC workbench (Active Code, assign, price).
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from procurement_api.api.auth import CurrentUser

router = APIRouter(prefix="/api/v1/mail", tags=["Mail"])
logger = logging.getLogger(__name__)


class MailRecipient(BaseModel):
    email: str = Field(min_length=3, max_length=200, pattern=r"^[^@\s]+@[^@\s]+$")
    name: str = Field(default="", max_length=200)


class MailIn(BaseModel):
    to: list[MailRecipient] = Field(min_length=1, max_length=50)
    cc: list[MailRecipient] = Field(default_factory=list, max_length=50)
    subject: str = Field(min_length=1, max_length=300)
    text: str = Field(min_length=1, max_length=100_000)


class MailOut(BaseModel):
    sent: bool
    to: list[str]
    cc: list[str]


@router.post("/send", summary="Send a mail (company webmail)", response_model=MailOut,
             responses={422: {"description": "Bad recipients"},
                        502: {"description": "Webmail or ops-workflow error"},
                        503: {"description": "OPSFLOW_UNAVAILABLE, MAIL_NOT_CONFIGURED"}})
async def send_mail(request: Request, body: MailIn, user: CurrentUser) -> MailOut:
    await request.app.state.mailer.send(body.model_dump())
    logger.info("Mail sent by %s to %d recipient(s): %s", user.employee_number,
                len(body.to) + len(body.cc), body.subject)
    return MailOut(sent=True, to=[r.email for r in body.to], cc=[r.email for r in body.cc])
