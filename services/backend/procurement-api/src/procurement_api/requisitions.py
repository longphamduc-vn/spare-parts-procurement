"""Purchase requisitions: register, save, review steps, list (docs/sso-simulation-and-api-data-plan.md, step 4).

The web keeps the review rules (``utils/review.ts``); the API keeps the requisitions, says who may
change them, stamps every review step with the logged-in user and the time, and refuses a save
made from an outdated copy (``version``).

Rights (auth/permissions.py, docs/plans/permissions-plan.md):

* reading: any logged-in user (scopes come with step 7 of the plan);
* registering: ``requisition.create`` (Engineers, for themselves; super admins for anyone);
* saving: ``requisition.edit`` on one's own requisition, or ``requisition.review`` (LEC);
* review steps in the role REVIEWER need ``requisition.review``, in the role ADMIN the role ADMIN;
* everyone else only reads.

Numbers: the API gives every registered requisition its ``code`` ``REQ-<year>-NNN`` (the number the
browser showed meanwhile is replaced), and a save keeps it.
"""

from __future__ import annotations

import re
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.auth import permissions as perms
from procurement_api.db import utcnow
from procurement_api.errors import AppError, ConflictError, ForbiddenError, NotFoundError
from procurement_api.models import Requisition, RequisitionCounter, RequisitionEvent
from procurement_api.models.requisition import REQUISITION_PURPOSES, REQUISITION_STATUSES

EVENT_ROLES = ("REQUESTOR", "REVIEWER", "ADMIN")
# Fields of an event the API sets itself; a value sent for them is ignored.
_STAMPED = ("by", "byEmployeeId", "at")
_EVENT_COLUMNS = ("id", "action", "role", "stage", "note")
# Who the requisition is for: kept as registered unless LEC / ADMIN change it.
_REQUESTOR_FIELDS = ("requestorEmployeeId", "requestorName", "requestedBy")
_CODE = re.compile(r"^REQ-(\d{4})-(\d+)$")
# A quote-only requisition never reaches these.
_PO_STATUSES = ("ORDERED", "FULFILLED")
# Fields only some roles change (docs/plans/permissions-plan.md, step 9).
FIELD_PERMISSIONS: dict[str, tuple[str, ...]] = {
    # LEC: re-schedule of the usage plan, ETD and ETA.
    "requisition.delivery": ("replannedUsageStart", "replannedUsageEnd", "replanNote", "replannedBy",
                             "replannedAt", "etd", "eta", "deliveryUpdatedBy", "deliveryUpdatedAt"),
    # Engineer: their usage plan.
    "requisition.edit": ("usageStart", "usageEnd"),
}


@dataclass(frozen=True)
class Actor:
    sso_id: str
    employee_id: str
    name: str
    role: str
    super_admin: bool = False
    #: A lead of their organisation node (``person.is_lead``).
    is_lead: bool = False
    #: Data limited by the scopes of the permission table (``Settings.enforce_scopes``).
    scoped: bool = False
    #: Position of the user (``positions.py``): department, team id, part, process.
    dept_code: str = ""
    team_id: str = ""
    part: str = ""
    process: str = ""

    def scope(self, permission: str) -> str | None:
        return perms.scope_of(self.role, permission, super_admin=self.super_admin, is_lead=self.is_lead)

    def can(self, permission: str) -> bool:
        return self.scope(permission) is not None

    @property
    def manages(self) -> bool:
        """Reviews and changes anyone's requisitions (LEC, super admins)."""
        return self.can("requisition.review")

    @property
    def key(self) -> str:
        """Who the actor is in stored data (owners, "updated by"): the employee number; the sample
        loader, which has none, by its name."""
        return self.employee_id or self.sso_id

    @property
    def label(self) -> str:
        return f"{self.employee_id} ({self.name})" if self.employee_id and self.name else self.name or self.sso_id


@dataclass(frozen=True)
class Stored:
    row: Requisition
    events: list[RequisitionEvent]

    def document(self) -> dict[str, Any]:
        return {**self.row.data, "id": self.row.id, "reviewHistory": [event_dict(e) for e in self.events]}


def _iso(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


def event_dict(ev: RequisitionEvent) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": ev.event_id, "action": ev.action, "by": ev.by_name, "byEmployeeId": ev.by_employee_id,
        "role": ev.role, "at": _iso(ev.at),
    }
    if ev.stage:
        out["stage"] = ev.stage
    if ev.note:
        out["note"] = ev.note
    return {**ev.data, **out}


def _new_id(prefix: str) -> str:
    return f"{prefix}-{utcnow():%Y%m%d}-{secrets.token_hex(3).upper()}"


def _text(doc: dict[str, Any], key: str) -> str:
    value = doc.get(key)
    return value.strip() if isinstance(value, str) else ""


def _invalid(detail: str, code: str = "REQUISITION_INVALID") -> AppError:
    return AppError(detail, code=code, status_code=422)


def _apply(row: Requisition, doc: dict[str, Any]) -> None:
    """Store the document (without its history) and copy the searched fields to their columns."""
    status = _text(doc, "status")
    if status not in REQUISITION_STATUSES:
        raise _invalid(f"Unknown status '{status}' of requisition {row.id}.")
    data = {k: v for k, v in doc.items() if k not in ("id", "reviewHistory")}
    row.data = data
    row.status = status
    row.purpose = purpose_of(doc)
    row.review_stage = _text(doc, "reviewStage")[:20]
    row.team = _text(doc, "team")[:50]
    row.item_code = (_text(doc, "itemCode") or _text(doc, "code"))[:50]
    row.batch_id = _text(doc, "batchId")[:50]
    row.requestor_employee_id = _text(doc, "requestorEmployeeId")[:50]
    row.requested_at = _text(doc, "createdAt")[:40]


def purpose_of(doc: dict[str, Any]) -> str:
    """The document's purpose; older documents without one are purchases."""
    return _text(doc, "purpose") or "PURCHASE"


_QUOTE_CLOSABLE_STATUSES = frozenset({"SUBMITTED", "UNDER_REVIEW", "FEEDBACK_PENDING", "PENDING", "APPROVED"})
_QUOTE_PURPOSES = frozenset({"BUDGET", "NEW_MODEL", "COMPARE", "PRICE_UPDATE", "OTHER"})
_ISO_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _check_quote_request(old_status: str, doc: dict[str, Any]) -> None:
    """A quote-only requisition leaving draft says why the price is asked for and by when.
    Older ones, submitted before these fields, are not checked again."""
    if _text(doc, "status") == "DRAFT" or old_status not in ("", "DRAFT"):
        return
    if _text(doc, "quotePurpose") not in _QUOTE_PURPOSES or not _ISO_DAY.match(_text(doc, "quoteDueDate")):
        raise _invalid("A quote-only requisition needs why the price is asked for and the day it is needed by.",
                       code="REQUISITION_QUOTE_FIELDS")


def _check_purpose(actor: Actor, old: dict[str, Any] | None, doc: dict[str, Any]) -> None:
    """Quote-only rules: never ordered; QUOTED may be set directly by LEC once submitted (skipping
    leader/cost review) or after approval; purpose fixed once submitted."""
    purpose, status = purpose_of(doc), _text(doc, "status")
    if purpose not in REQUISITION_PURPOSES:
        raise _invalid(f"Unknown purpose '{purpose}'.")
    old_status = _text(old, "status") if old is not None else ""
    if old is not None and purpose != purpose_of(old) and old_status != "DRAFT":
        raise _invalid("The purpose of a requisition cannot change once it is submitted.",
                       code="REQUISITION_PURPOSE_LOCKED")
    if purpose == "QUOTE_ONLY" and status in _PO_STATUSES:
        raise _invalid("A quote-only requisition is never ordered: turn it into a purchase first.",
                       code="REQUISITION_QUOTE_ONLY_NO_PO")
    if status == "QUOTED" and old_status != "QUOTED":
        if purpose != "QUOTE_ONLY" or old_status not in _QUOTE_CLOSABLE_STATUSES:
            raise _invalid("Only a submitted or approved quote-only requisition can be closed as quoted.",
                           code="REQUISITION_INVALID_STATUS")
        if not actor.manages:
            raise ForbiddenError("Only an LEC closes a requisition as quoted.", code="REQUISITION_FORBIDDEN")
    if purpose == "QUOTE_ONLY":
        _check_quote_request(old_status, doc)


def _event_row(requisition_id: str, event: dict[str, Any], actor: Actor) -> RequisitionEvent:
    action, role = _text(event, "action"), _text(event, "role")
    if not action:
        raise _invalid("A review step needs its action.")
    if role not in EVENT_ROLES:
        raise _invalid(f"Unknown role '{role}' of a review step.")
    if role == "REVIEWER" and not actor.manages or role == "ADMIN" and not (actor.role == "ADMIN" or actor.super_admin):
        raise ForbiddenError(f"A review step as {role} needs the role "
                             f"{'LEC' if role == 'REVIEWER' else 'ADMIN'}.",
                             code="REQUISITION_FORBIDDEN")
    return RequisitionEvent(
        requisition_id=requisition_id,
        event_id=(_text(event, "id") or _new_id("RE"))[:80],
        action=action[:30], role=role, stage=_text(event, "stage")[:20], note=_text(event, "note"),
        by_sso_id=actor.sso_id, by_employee_id=actor.employee_id, by_name=actor.name or actor.sso_id,
        at=utcnow(),
        data={k: v for k, v in event.items() if k not in (*_STAMPED, *_EVENT_COLUMNS)},
    )


def owns(actor: Actor, row: Requisition) -> bool:
    return bool(actor.employee_id) and row.requestor_employee_id == actor.employee_id


def _keep_requestor(actor: Actor, row: Requisition, doc: dict[str, Any]) -> dict[str, Any]:
    """Keep who the requisition is for: only LEC / ADMIN change it, and a field they leave out stays
    as stored (ownership is the employee number alone, so a blank one locks the requestor out)."""
    for key in _REQUESTOR_FIELDS:
        if actor.manages and key in doc:
            continue
        doc.pop(key, None)
        if key in row.data:
            doc[key] = row.data[key]
    return doc


def _check_fields(actor: Actor, old: dict[str, Any], new: dict[str, Any]) -> None:
    """Refuse changes to fields the actor's role does not keep (ETD / ETA: LEC; usage plan: engineer)."""
    for permission, fields in FIELD_PERMISSIONS.items():
        if actor.can(permission):
            continue
        changed = [f for f in fields if (old.get(f) or None) != (new.get(f) or None)]
        if changed:
            raise ForbiddenError(f"Your role ({actor.role}) does not change {', '.join(changed)}.",
                                 code="REQUISITION_FIELD_FORBIDDEN", extra={"fields": changed})


def _check_writer(actor: Actor, permission: str = "requisition.edit") -> None:
    if not (actor.can(permission) or actor.manages):
        raise ForbiddenError(f"The role {actor.role} only reads requisitions.", code="REQUISITION_FORBIDDEN")


async def _events(db: AsyncSession, ids: list[str]) -> dict[str, list[RequisitionEvent]]:
    out: dict[str, list[RequisitionEvent]] = {i: [] for i in ids}
    if ids:
        rows = await db.scalars(select(RequisitionEvent)
                                .where(RequisitionEvent.requisition_id.in_(ids))
                                .order_by(RequisitionEvent.seq))
        for ev in rows:
            out[ev.requisition_id].append(ev)
    return out


async def get(db: AsyncSession, requisition_id: str) -> Stored:
    row = await db.get(Requisition, requisition_id)
    if row is None:
        raise NotFoundError(f"Requisition {requisition_id} not found.", code="REQUISITION_NOT_FOUND")
    return Stored(row, (await _events(db, [row.id]))[row.id])


@dataclass(frozen=True)
class RequisitionFilter:
    """What a list asks for: empty values do not filter."""

    statuses: list[str] | None = None
    team: str = ""
    requestor: str = ""
    item_code: str = ""
    batch_id: str = ""
    purpose: str = ""
    limit: int = 500
    offset: int = 0


async def list_requisitions(
    db: AsyncSession, filt: RequisitionFilter | None = None, *,
    teams: frozenset[str] | None = None, requestors: frozenset[str] | None = None,
) -> tuple[list[Stored], int]:
    """``teams`` / ``requestors``: what the user reaches (``scopes.py``); None = no limit."""
    f = filt or RequisitionFilter()
    query = select(Requisition)
    if teams is not None:
        query = query.where(Requisition.team.in_(teams))
    if requestors is not None:
        query = query.where(func.upper(Requisition.requestor_employee_id).in_(requestors))
    if f.statuses:
        query = query.where(Requisition.status.in_(f.statuses))
    for column, value in ((Requisition.team, f.team), (Requisition.requestor_employee_id, f.requestor),
                          (Requisition.item_code, f.item_code), (Requisition.batch_id, f.batch_id),
                          (Requisition.purpose, f.purpose)):
        if value:
            query = query.where(column == value)
    total = await db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = list(await db.scalars(query.order_by(Requisition.requested_at.desc(), Requisition.id)
                                 .limit(f.limit).offset(f.offset)))
    events = await _events(db, [r.id for r in rows])
    return [Stored(r, events[r.id]) for r in rows], total


def _set_requestor(doc: dict[str, Any], actor: Actor) -> None:
    """A REQUESTOR registers for themself; LEC / ADMIN may name someone else."""
    named = _text(doc, "requestorEmployeeId")
    if named and named != actor.employee_id and not actor.manages:
        raise ForbiddenError("A REQUESTOR registers requisitions only for themself.",
                             code="REQUISITION_FORBIDDEN")
    if not named:
        doc["requestorEmployeeId"] = actor.employee_id
        doc.setdefault("requestorName", actor.name)
        doc.setdefault("requestedBy", actor.label)


async def _next_codes(db: AsyncSession, count: int) -> list[str]:
    """``count`` new numbers of this year. The first time in a year the count starts after the
    highest ``REQ-<year>-NNN`` already stored, so a number given before the counter row existed
    is never given again."""
    year = utcnow().year
    counter = await db.scalar(select(RequisitionCounter).where(RequisitionCounter.year == year)
                              .with_for_update())
    if counter is None:
        last = 0
        for data in await db.scalars(select(Requisition.data)):
            match = _CODE.match(str((data or {}).get("code") or ""))
            if match and int(match.group(1)) == year:
                last = max(last, int(match.group(2)))
        counter = RequisitionCounter(year=year, last=last)
        db.add(counter)
    first = counter.last + 1
    counter.last += count
    return [f"REQ-{year}-{n:03d}" for n in range(first, first + count)]


async def create(db: AsyncSession, actor: Actor, docs: list[dict[str, Any]]) -> list[Stored]:
    """Register requisitions, all or none. Their review history starts empty."""
    if not actor.can("requisition.create"):
        raise ForbiddenError(f"The role {actor.role} does not register requisitions.", code="REQUISITION_FORBIDDEN")
    rows: list[Requisition] = []
    seen: set[str] = set()
    for source in docs:
        doc = dict(source)
        rid = (_text(doc, "id") or _new_id("REQ"))[:50]
        if rid in seen or await db.get(Requisition, rid) is not None:
            raise ConflictError(f"Requisition {rid} already exists.", code="REQUISITION_EXISTS")
        seen.add(rid)
        doc.setdefault("status", "DRAFT")
        doc.setdefault("createdAt", _iso(utcnow()))
        _check_purpose(actor, None, doc)
        _set_requestor(doc, actor)
        row = Requisition(id=rid, version=1, created_by=actor.key, updated_by=actor.key)
        _apply(row, doc)
        rows.append(row)
    for row, code in zip(rows, await _next_codes(db, len(rows)), strict=True):
        data = dict(row.data)
        old = _text(data, "code")
        if old and not old.startswith("REQ-"):
            # An item code sent as ``code`` (older browsers): kept as ``itemCode``.
            data["itemCode"] = data.get("itemCode") or old
        data["code"] = code
        row.data = data
    db.add_all(rows)
    await db.commit()
    return [Stored(r, []) for r in rows]


@dataclass(frozen=True)
class Change:
    """One save: the version it was read at, the new document (None: unchanged) and review steps."""

    version: int
    doc: dict[str, Any] | None
    events: list[dict[str, Any]]


async def save(db: AsyncSession, actor: Actor, requisition_id: str, change: Change) -> Stored:
    """Save the requisition and/or add review steps, as one change."""
    version, doc, events = change.version, change.doc, change.events
    _check_writer(actor)
    stored = await get(db, requisition_id)
    row = stored.row
    if not (actor.manages or owns(actor, row)):
        raise ForbiddenError("Only the requestor or an LEC changes this requisition.",
                             code="REQUISITION_FORBIDDEN")
    if version != row.version:
        raise ConflictError("Someone saved this requisition since you read it; read it again.",
                            code="REQUISITION_CHANGED", extra={"current_version": row.version})
    if doc is not None:
        if _text(doc, "id") and _text(doc, "id") != row.id:
            raise _invalid("The requisition id cannot change.")
        doc = _keep_requestor(actor, row, dict(doc))
        if "code" in row.data:
            doc["code"] = row.data["code"]
        _check_fields(actor, row.data, doc)
        _check_purpose(actor, row.data, doc)
        _apply(row, doc)
    new_events = [_event_row(row.id, e, actor) for e in events]
    if doc is None and not new_events:
        raise _invalid("Nothing to save.")
    row.version += 1
    row.updated_by = actor.key
    row.updated_at = utcnow()
    db.add_all(new_events)
    await db.commit()
    return await get(db, row.id)


# ------------------------------------------------------------------ sample data

def _parse_time(value: Any) -> datetime:
    if isinstance(value, str) and value:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
        except ValueError:
            pass  # not an ISO time: treated as missing, like an empty value
    return utcnow()


async def import_documents(db: AsyncSession, docs: list[dict[str, Any]], user: str) -> int:
    """Load sample requisitions with their history as they are (sample_seed.py). Does not commit."""
    for doc in docs:
        row = Requisition(id=_text(doc, "id")[:50], version=1, created_by=user, updated_by=user)
        _apply(row, doc)
        db.add(row)
        for ev in doc.get("reviewHistory") or []:
            db.add(RequisitionEvent(
                requisition_id=row.id, event_id=(_text(ev, "id") or _new_id("RE"))[:80],
                action=_text(ev, "action")[:30] or "COMMENT", role=_text(ev, "role") or "REQUESTOR",
                stage=_text(ev, "stage")[:20], note=_text(ev, "note"), by_sso_id=user,
                by_employee_id=_text(ev, "byEmployeeId"), by_name=_text(ev, "by"),
                at=_parse_time(ev.get("at")),
                data={k: v for k, v in ev.items() if k not in (*_STAMPED, *_EVENT_COLUMNS)},
            ))
    await db.flush()
    return len(docs)
