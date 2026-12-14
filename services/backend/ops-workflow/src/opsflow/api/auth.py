"""API Key authentication and scope-based authorization for consumers.

Keys are configured through environment variables (see ``opsflow.settings``):

* ``OPSFLOW_API_KEY`` / ``OPSFLOW_ADMIN_KEY`` - operator and admin keys
* ``OPSFLOW_API_KEYS`` - JSON map of plain keys to ``{consumer_id, scopes}``
* ``OPSFLOW_API_KEYS_HASHED`` - JSON map of SHA-256 key hashes to ``{consumer_id, scopes}``

Built-in development keys are only active when ``OPSFLOW_ENV=development`` and
no key has been configured.
"""

from __future__ import annotations

import hashlib
import hmac
from collections.abc import Callable
from typing import Annotated, Any

from fastapi import Depends, HTTPException, Security, status
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer

from opsflow.settings import get_settings

api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)
bearer_security = HTTPBearer(auto_error=False)

# Keys registered at runtime (tests, embedding applications).
_RUNTIME_KEYS: dict[str, dict[str, Any]] = {}


def register_api_key(api_key: str, consumer_id: str, scopes: set[str]) -> None:
    """Register or update an active API key with designated scopes."""
    _RUNTIME_KEYS[api_key] = {"consumer_id": consumer_id, "scopes": set(scopes)}


def revoke_api_key(api_key: str) -> None:
    """Remove a runtime-registered API key."""
    _RUNTIME_KEYS.pop(api_key, None)


class AuthenticatedConsumer:
    """Represents the validated API consumer and their granted scopes."""

    def __init__(self, consumer_id: str, scopes: set[str] | frozenset[str]) -> None:
        self.consumer_id = consumer_id
        self.scopes = set(scopes)

    @property
    def is_admin(self) -> bool:
        return "admin" in self.scopes

    def has_scope(self, scope: str) -> bool:
        return self.is_admin or scope in self.scopes


def _lookup(key: str) -> AuthenticatedConsumer | None:
    runtime = _RUNTIME_KEYS.get(key)
    if runtime:
        return AuthenticatedConsumer(runtime["consumer_id"], runtime["scopes"])

    settings = get_settings()
    for configured, entry in settings.api_keys.items():
        if hmac.compare_digest(configured.encode("utf-8"), key.encode("utf-8")):
            return AuthenticatedConsumer(entry.consumer_id, entry.scopes)

    if settings.api_keys_hashed:
        digest = hashlib.sha256(key.encode("utf-8")).hexdigest()
        for configured_hash, entry in settings.api_keys_hashed.items():
            if hmac.compare_digest(configured_hash, digest):
                return AuthenticatedConsumer(entry.consumer_id, entry.scopes)
    return None


async def get_current_consumer(
    api_key_hdr: Annotated[str | None, Security(api_key_header)] = None,
    bearer_creds: Annotated[HTTPAuthorizationCredentials | None, Security(bearer_security)] = None,
) -> AuthenticatedConsumer:
    """Extract and validate consumer credentials from X-API-Key or Bearer token."""
    key = api_key_hdr or (bearer_creds.credentials if bearer_creds else None)

    if not key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing API Key. Provide 'X-API-Key' header or Bearer token.",
            headers={"WWW-Authenticate": "ApiKey"},
        )

    consumer = _lookup(key)
    if consumer is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or revoked API Key.",
            headers={"WWW-Authenticate": "ApiKey"},
        )
    return consumer


def require_scope(required_scope: str) -> Callable[..., Any]:
    """Dependency factory checking that consumer has the required permission scope."""

    async def _scope_checker(
        consumer: Annotated[AuthenticatedConsumer, Depends(get_current_consumer)],
    ) -> AuthenticatedConsumer:
        if not consumer.has_scope(required_scope):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Forbidden: Consumer lacks required scope '{required_scope}'",
            )
        return consumer

    return _scope_checker
