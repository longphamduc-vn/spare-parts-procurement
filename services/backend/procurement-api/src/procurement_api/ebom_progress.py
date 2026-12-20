"""The Progress tab (docs/plans/ebom-plan.md, section 8.4): how far the EBOM of a process covers its
machines or units. It measures coverage, not correctness.

Per machine (or unit): assemblies with a row of their own; required types met over attached (types
attached to it or to a target under it); rows at machine or unit level, which are real registrations
shown for review; assemblies that differ from their similar targets; the last save on it. An
assembly differs when it lacks a code (or substitute group) that more than half of the other similar
assemblies have, or holds one that fewer than half of them have; groups under ``MIN_SIMILAR``
assemblies are skipped.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.ebom_eval import (
    EvalData,
    RowRef,
    catalog_groups,
    category_names,
    load_req_types,
    planned_models,
    req_status,
)
from procurement_api.ebom_read import check_process
from procurement_api.ebom_targets import (
    ASSEMBLY,
    ASSEMBLY_LENGTH,
    MACHINE,
    MACHINE_LENGTH,
    UNIT_LENGTH,
    Target,
    load_targets,
)
from procurement_api.models import EbomChange, EbomProcessItem, EbomRow, EbomSave
from procurement_api.parts_index import PartsIndex, load_parts

MIN_SIMILAR = 3


@dataclass
class ProgressLine:
    code: str
    level: str
    line_id: str
    machine: str
    unit: str
    assemblies: int
    assemblies_with_codes: int
    required_attached: int
    required_met: int
    #: Names of the required types missing somewhere on it.
    missing_types: list[str]
    #: Rows on the machine or its units (on the unit, for a unit).
    coarse_rows: int
    #: Assemblies that differ from their similar targets.
    differs: list[str]
    updated_at: datetime | None


@dataclass
class ProgressView:
    process: str
    level: str
    lines: list[ProgressLine] = field(default_factory=list)
    #: Codes of the process, and those on no target yet.
    codes: int = 0
    codes_not_placed: int = 0


def differing(targets: dict[str, Target], own: dict[str, set[str]]) -> set[str]:
    """Assemblies whose families (``own``) differ from those of their similar assemblies."""
    groups: dict[str, list[str]] = defaultdict(list)
    for t in targets.values():
        if t.level == ASSEMBLY:
            groups[t.similar_key].append(t.code)
    out: set[str] = set()
    for codes in groups.values():
        if len(codes) < MIN_SIMILAR:
            continue
        counts = Counter(f for c in codes for f in own.get(c, ()))
        others = len(codes) - 1
        for c in codes:
            mine = own.get(c, set())
            for family, n in counts.items():
                have = n - (family in mine)
                if (family in mine and have * 2 < others) or (family not in mine and have * 2 > others):
                    out.add(c)
                    break
    return out


async def _last_saves(db: AsyncSession, process: str) -> dict[str, datetime]:
    stmt = (select(EbomChange.target_code, func.max(EbomSave.changed_at))
            .join(EbomSave, EbomSave.id == EbomChange.save_id)
            .where(EbomChange.process_code == process, EbomChange.target_code != "")
            .group_by(EbomChange.target_code))
    return {target: at for target, at in await db.execute(stmt)}


async def _required(db: AsyncSession, process: str, ctx: _Context) -> list[tuple[str, str, bool]]:
    """(type name, target, met) of every target of every required type."""
    rows = ctx.refs
    groups = await catalog_groups(db, {c for r in rows for c in ctx.parts.family(r.item)})
    data = EvalData(ctx.targets, await planned_models(db, process), ctx.parts, groups, await category_names(db))
    out: list[tuple[str, str, bool]] = []
    for t in (await load_req_types(db, process)).values():
        out += [(t.name, target, met) for target, met in req_status(t, rows, data).items()]
    return out


@dataclass
class _Context:
    targets: dict[str, Target]
    parts: PartsIndex
    refs: list[RowRef]


def _line(head: Target, facts: _Facts) -> ProgressLine:
    assemblies = facts.assemblies.get(head.code, [])
    required = [(name, met) for name, target, met in facts.required if target.startswith(head.code)]
    last = [at for target, at in facts.last.items() if target.startswith(head.code)]
    return ProgressLine(
        code=head.code, level=head.level, line_id=head.line_id, machine=head.machine, unit=head.unit,
        assemblies=len(assemblies), assemblies_with_codes=sum(1 for a in assemblies if facts.own.get(a)),
        required_attached=len(required), required_met=sum(1 for _n, met in required if met),
        missing_types=sorted({name for name, met in required if not met}),
        coarse_rows=sum(n for t, n in facts.coarse.items() if t.startswith(head.code)),
        differs=sorted(a for a in assemblies if a in facts.differs),
        updated_at=max(last) if last else None,
    )


@dataclass
class _Facts:
    #: Head code -> its assemblies.
    assemblies: dict[str, list[str]]
    #: Target -> families of its own rows.
    own: dict[str, set[str]]
    #: Rows per machine or unit target.
    coarse: Counter[str]
    required: list[tuple[str, str, bool]]
    differs: set[str]
    last: dict[str, datetime]


async def progress(db: AsyncSession, process_code: str, level: str = MACHINE, line: str = "") -> ProgressView:
    process = await check_process(db, process_code)
    targets = await load_targets(db, process)
    parts = await load_parts(db)
    rows = list(await db.scalars(select(EbomRow).where(EbomRow.process_code == process)))
    ctx = _Context(targets, parts, [RowRef(r.target_code, r.item) for r in rows])
    own: dict[str, set[str]] = defaultdict(set)
    for r in rows:
        own[r.target_code].add(parts.family_key(r.item))
    length = MACHINE_LENGTH if level == MACHINE else UNIT_LENGTH
    assemblies: dict[str, list[str]] = defaultdict(list)
    for t in targets.values():
        if t.level == ASSEMBLY:
            assemblies[t.code[:length]].append(t.code)
    facts = _Facts(assemblies, own, Counter(r.target_code for r in rows if len(r.target_code) < ASSEMBLY_LENGTH),
                   await _required(db, process, ctx), differing(targets, own), await _last_saves(db, process))
    heads = sorted((t for t in targets.values() if len(t.code) == length and (not line or t.line_id == line)),
                   key=lambda t: t.code)
    view = ProgressView(process, level, [_line(h, facts) for h in heads])
    placed = {parts.family_key(r.item) for r in rows}
    codes = list(await db.scalars(select(EbomProcessItem.item).where(EbomProcessItem.process_code == process)))
    view.codes, view.codes_not_placed = len(codes), sum(1 for c in codes if parts.family_key(c) not in placed)
    return view
