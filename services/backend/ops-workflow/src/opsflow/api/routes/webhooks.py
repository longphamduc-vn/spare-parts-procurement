"""Webhooks subscription API routes (persisted; dispatched by the engine runtime).

Every delivery is signed with HMAC-SHA256 over the raw JSON body using the
subscription secret and sent in the ``X-Signature`` header. Event types:

* ``run.succeeded`` / ``run.failed`` / ``run.cancelled`` / ``run.waiting_approval``
* the workflow ``publish.event`` (e.g. ``equipment.status.updated``) on success
* ``*`` subscribes to everything
"""

import secrets as pysecrets
from typing import Annotated, Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, status

from opsflow.api.auth import AuthenticatedConsumer, require_scope
from opsflow.api.routes.workflows import get_repository, get_runtime
from opsflow.api.schemas import WebhookSubscriptionRequest, WebhookSubscriptionResponse
from opsflow.runtime import EngineRuntime
from opsflow.store.repository import RunRepository

router = APIRouter(prefix="/api/v1/webhooks", tags=["Webhooks"])


def _owner_filter(consumer: AuthenticatedConsumer) -> str | None:
    """Admins see every subscription; other consumers only their own."""
    return None if consumer.is_admin else consumer.consumer_id


@router.get(
    "/subscriptions",
    response_model=list[WebhookSubscriptionResponse],
    summary="List webhook subscriptions",
)
async def list_webhook_subscriptions(
    consumer: Annotated[AuthenticatedConsumer, Depends(require_scope("webhooks:manage"))],
    repo: Annotated[RunRepository, Depends(get_repository)],
) -> list[WebhookSubscriptionResponse]:
    """List webhook subscriptions owned by the caller."""
    subs = await repo.list_webhook_subscriptions(_owner_filter(consumer))
    return [
        WebhookSubscriptionResponse(
            id=s.id,
            target_url=s.target_url,
            event_types=list(s.event_types or []),
            created_at=s.created_at.isoformat(),
        )
        for s in subs
    ]


@router.post(
    "/subscriptions",
    status_code=status.HTTP_201_CREATED,
    response_model=WebhookSubscriptionResponse,
    summary="Register a webhook subscription",
)
async def create_webhook_subscription(
    payload: WebhookSubscriptionRequest,
    consumer: Annotated[AuthenticatedConsumer, Depends(require_scope("webhooks:manage"))],
    repo: Annotated[RunRepository, Depends(get_repository)],
) -> WebhookSubscriptionResponse:
    """Register a consumer endpoint to receive signed event notifications."""
    parsed = urlparse(payload.target_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="target_url must be an absolute http(s) URL",
        )
    if not payload.event_types:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="event_types must contain at least one event type (or '*')",
        )
    rec = await repo.add_webhook_subscription(
        consumer_id=consumer.consumer_id,
        target_url=payload.target_url,
        event_types=list(payload.event_types),
        secret=payload.secret or pysecrets.token_hex(32),
    )
    return WebhookSubscriptionResponse(
        id=rec.id,
        target_url=rec.target_url,
        event_types=list(rec.event_types or []),
        created_at=rec.created_at.isoformat(),
    )


@router.delete("/subscriptions/{sub_id}", summary="Delete a webhook subscription")
async def delete_webhook_subscription(
    sub_id: str,
    consumer: Annotated[AuthenticatedConsumer, Depends(require_scope("webhooks:manage"))],
    repo: Annotated[RunRepository, Depends(get_repository)],
) -> dict[str, str]:
    if not await repo.delete_webhook_subscription(sub_id, _owner_filter(consumer)):
        raise HTTPException(status_code=404, detail=f"Subscription '{sub_id}' not found")
    return {"id": sub_id, "status": "deleted"}


@router.get("/dead-letters", summary="List undeliverable webhook events")
async def list_dead_letters(
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("admin"))],
    runtime: Annotated[EngineRuntime, Depends(get_runtime)],
) -> list[dict[str, Any]]:
    """Events that exhausted all delivery attempts since the engine started."""
    return runtime.dead_letters
