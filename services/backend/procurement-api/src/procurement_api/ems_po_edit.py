"""Changes people make to the EMS PO lines (docs/plans/ems-po-tracking-plan.md): an Admin's
corrections of fields EMS has wrong, and an LEC setting aside a rejected PRV created by mistake.
EMS is never written: a correction is stored next to the EMS value it replaces.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.ems_po_read import CORRECTABLE
from procurement_api.errors import AppError, NotFoundError
from procurement_api.models import EmsPoCorrection, EmsPoLine

MAX_VALUE = 200
MAX_NOTE = 500
#: Corrections one import may hold.
MAX_BATCH = 5000


@dataclass(frozen=True)
class Correction:
    wo_no: str
    field: str
    #: Empty, or the EMS value itself: the correction is removed and EMS shows again.
    value: str


@dataclass
class CorrectionResult:
    set: int = 0
    cleared: int = 0
    unchanged: int = 0


def _problems(items: list[Correction], lines: dict[str, EmsPoLine]) -> list[dict[str, Any]]:
    errors: list[dict[str, Any]] = []
    for row, c in enumerate(items, start=1):
        if c.field not in CORRECTABLE:
            message = f"'{c.field}' cannot be corrected; one of {', '.join(CORRECTABLE)}."
        elif c.wo_no not in lines:
            message = f"No line {c.wo_no or '(empty WO No)'}: load its month first."
        elif len(c.value.strip()) > MAX_VALUE:
            message = f"At most {MAX_VALUE} characters."
        else:
            continue
        errors.append({"row": row, "wo_no": c.wo_no, "field": c.field, "message": message})
    return errors


async def apply_corrections(db: AsyncSession, items: list[Correction], by: str) -> CorrectionResult:
    """Store the corrections, all or none: one bad row refuses the whole batch (CORRECTIONS_INVALID)."""
    if len(items) > MAX_BATCH:
        raise AppError(f"At most {MAX_BATCH} corrections at once.", code="CORRECTIONS_INVALID", status_code=422)
    wo_nos = sorted({c.wo_no for c in items})
    lines = {ln.wo_no: ln for ln in await db.scalars(select(EmsPoLine).where(EmsPoLine.wo_no.in_(wo_nos)))}
    errors = _problems(items, lines)
    if errors:
        raise AppError(f"{len(errors)} row(s) cannot be applied: nothing was saved.", code="CORRECTIONS_INVALID",
                       status_code=422, extra={"errors": errors[:200]})
    existing = {
        (c.wo_no, c.field): c
        for c in await db.scalars(select(EmsPoCorrection).where(EmsPoCorrection.wo_no.in_(wo_nos)))
    }
    result = CorrectionResult()
    for c in items:
        value = c.value.strip()
        ems_value = str(getattr(lines[c.wo_no], c.field) or "")
        stored = existing.get((c.wo_no, c.field))
        if not value or value == ems_value:
            if stored is None:
                result.unchanged += 1
            else:
                await db.delete(stored)
                del existing[(c.wo_no, c.field)]
                result.cleared += 1
        elif stored is not None and stored.value == value:
            result.unchanged += 1
        else:
            if stored is None:
                stored = EmsPoCorrection(wo_no=c.wo_no, field=c.field)
                db.add(stored)
                existing[(c.wo_no, c.field)] = stored
            stored.value, stored.ems_value, stored.updated_by = value, ems_value, by
            result.set += 1
    await db.commit()
    return result


async def set_ignored(db: AsyncSession, wo_no: str, ignored: bool, note: str, by: str) -> EmsPoLine:
    """Set a line aside (a rejected PRV created by mistake) with the reason, or take it back."""
    line = await db.get(EmsPoLine, wo_no)
    if line is None:
        raise NotFoundError(f"No line {wo_no}.")
    note = note.strip()
    if ignored and not note:
        raise AppError("Say why the line is set aside.", code="NOTE_REQUIRED", status_code=422)
    line.ignored = ignored
    line.ignore_note = note[:MAX_NOTE] if ignored else ""
    line.ignored_by = by if ignored else ""
    await db.commit()
    return line
