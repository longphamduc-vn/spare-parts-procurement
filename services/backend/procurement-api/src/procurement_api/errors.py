"""Domain errors. Routes and services raise these; the API turns them into RFC 7807 responses."""

from __future__ import annotations

from typing import Any


class AppError(Exception):
    """An error with an HTTP status and a stable machine-readable code."""

    status_code = 400
    code = "BAD_REQUEST"

    def __init__(
        self,
        detail: str,
        *,
        code: str | None = None,
        status_code: int | None = None,
        extra: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(detail)
        self.detail = detail
        #: More members of the problem+json body (e.g. ``errors`` of a batch).
        self.extra = extra or {}
        if code:
            self.code = code
        if status_code:
            self.status_code = status_code


class NotFoundError(AppError):
    status_code = 404
    code = "NOT_FOUND"


class ConflictError(AppError):
    """The request is valid but not in the current state (e.g. an illegal status transition)."""

    status_code = 409
    code = "CONFLICT"


class ForbiddenError(AppError):
    status_code = 403
    code = "FORBIDDEN"
