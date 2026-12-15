"""Send a mail through the company webmail (via ops-workflow, see ``procurement_api.mailer``).

``POST /api/v1/mail/send``: the list mails of the LEC workbench (Active Code, assign, price).
Mail never leaves the company: every recipient must be on a domain of MAIL_ALLOWED_DOMAINS.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from procurement_api.api.auth import CurrentUser
from procurement_api.errors import AppError
from procurement_api.settings import Settings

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


class MailDomainsOut(BaseModel):
    #: Domains mail may go to; empty: no mail is sent.
    domains: list[str]


def outside_company(emails: list[str], domains: tuple[str, ...]) -> list[str]:
    """The addresses whose domain is not one of ``domains``."""
    return [e for e in emails if e.rsplit("@", 1)[-1].lower() not in domains]


def check_recipients(emails: list[str], domains: tuple[str, ...]) -> None:
    if not domains:
        raise AppError("MAIL_ALLOWED_DOMAINS is not set: no mail is sent", code="MAIL_DOMAINS_NOT_SET", status_code=503)
    if outside := outside_company(emails, domains):
        raise AppError(f"Mail goes only to {', '.join(domains)}: {', '.join(outside)} is outside the company",
                       code="MAIL_OUTSIDE_COMPANY", status_code=422, extra={"emails": outside})


class MailOut(BaseModel):
    sent: bool
    to: list[str]
    cc: list[str]


@router.get("/domains", summary="Domains mail may go to", response_model=MailDomainsOut)
async def mail_domains(request: Request, user: CurrentUser) -> MailDomainsOut:
    settings: Settings = request.app.state.settings
    return MailDomainsOut(domains=list(settings.mail_domains))


@router.post("/send", summary="Send a mail (company webmail)", response_model=MailOut,
             responses={422: {"description": "Bad recipients, MAIL_OUTSIDE_COMPANY"},
                        502: {"description": "Webmail or ops-workflow error"},
                        503: {"description": "OPSFLOW_UNAVAILABLE, MAIL_NOT_CONFIGURED, MAIL_DOMAINS_NOT_SET"}})
async def send_mail(request: Request, body: MailIn, user: CurrentUser) -> MailOut:
    settings: Settings = request.app.state.settings
    check_recipients([r.email for r in [*body.to, *body.cc]], settings.mail_domains)
    await request.app.state.mailer.send(body.model_dump())
    logger.info("Mail sent by %s to %d recipient(s): %s", user.employee_number,
                len(body.to) + len(body.cc), body.subject)
    return MailOut(sent=True, to=[r.email for r in body.to], cc=[r.email for r in body.cc])
