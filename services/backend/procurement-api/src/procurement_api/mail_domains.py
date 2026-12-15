"""Mail never leaves the company: every address must be on a domain of MAIL_ALLOWED_DOMAINS."""

from __future__ import annotations

from procurement_api.errors import AppError


def outside_company(emails: list[str], domains: tuple[str, ...]) -> list[str]:
    """The addresses whose domain is not one of ``domains``."""
    return [e for e in emails if e.rsplit("@", 1)[-1].lower() not in domains]


def check_recipients(emails: list[str], domains: tuple[str, ...]) -> None:
    if not domains:
        raise AppError("MAIL_ALLOWED_DOMAINS is not set: no mail is sent", code="MAIL_DOMAINS_NOT_SET", status_code=503)
    if outside := outside_company(emails, domains):
        raise AppError(f"Mail goes only to {', '.join(domains)}: {', '.join(outside)} is outside the company",
                       code="MAIL_OUTSIDE_COMPANY", status_code=422, extra={"emails": outside})
