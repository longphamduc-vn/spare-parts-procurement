"""Substitute groups in a save of the parts data (docs/plans/ebom-plan.md, sections 4.2 and 5).

A group has at least one code and exactly one primary code; a code is in at most one group. The EBOM
holds one row per group on a target, so a group change may touch rows of any process:

* adding a code to a group while a target holds separate rows for two of its codes is refused, with
  the targets to merge by hand;
* removing a code from a group (or deleting the group) while rows hold that code needs a choice for
  each row: move it to the primary code, or keep the removed code. Moved rows join the same save.
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.ebom_changes import Change, Problems, Values
from procurement_api.models import EbomRow, SubstituteGroup
from procurement_api.models.parts import DIRECTIONS
from procurement_api.parts_index import GroupInfo

NAME_MAX = 200


@dataclass(frozen=True)
class GroupData:
    #: None: a new group (the server gives its id).
    id: str | None
    name: str
    primary: str
    codes: tuple[str, ...]
    direction: str = "TWO_WAY"
    note: str = ""
    #: The version read; None: a new group.
    version: int | None = None
    #: Shown by the screens; empty: who saves.
    created_by: str = ""


@dataclass(frozen=True)
class RowChoice:
    process_code: str
    target_code: str
    item: str
    #: True: the row moves to the primary code; False: it keeps the removed code.
    move: bool


@dataclass
class GroupDiff:
    """The groups before and after the save; ``touched``: those it changes or deletes."""

    before: dict[str, GroupInfo]
    after: dict[str, GroupInfo]
    touched: set[str]

    def codes(self) -> set[str]:
        return {c for groups in (self.before, self.after) for gid in self.touched
                if (g := groups.get(gid)) for c in g.codes}

    def family(self, code: str, after: bool = True) -> str | None:
        groups = self.after if after else self.before
        return next((g.id for g in groups.values() if code in g.codes), None)


@dataclass
class GroupContext:
    before: dict[str, GroupInfo]
    stored: dict[str, SubstituteGroup]
    #: Label of who saves (``created_by`` of a new group).
    user_label: str


def _codes(values: tuple[str, ...]) -> list[str]:
    return list(dict.fromkeys(c.strip().upper() for c in values if c.strip()))


def _check_group(ctx: GroupContext, data: GroupData, problems: Problems) -> bool:
    label = data.id or data.name
    before = len(problems.items)
    if not data.name.strip() or len(data.name.strip()) > NAME_MAX:
        problems.add(label, "name", "REQUIRED", f"A substitute group needs a name of 1 to {NAME_MAX} characters.")
    if not _codes(data.codes):
        problems.add(label, "codes", "REQUIRED", "A substitute group needs its codes.")
    elif data.primary.strip().upper() not in _codes(data.codes):
        problems.add(label, "primary", "PRIMARY_NOT_MEMBER", "The primary code must be one of the group's codes.")
    if data.direction not in DIRECTIONS:
        problems.add(label, "direction", "INVALID", f"Direction is one of {', '.join(DIRECTIONS)}.")
    if data.id is not None:
        stored = ctx.stored.get(data.id)
        if data.version is None and stored is not None:
            problems.add(data.id, None, "EXISTS", f"Substitute group {data.id} already exists.")
        elif data.version is not None and stored is None:
            problems.add(data.id, None, "NOT_FOUND", f"Substitute group {data.id} not found.")
        elif stored is not None and data.version != stored.version:
            problems.add(data.id, None, "CONFLICT", f"Someone saved substitute group {data.id} since it was read.")
    return len(problems.items) == before


def _after(ctx: GroupContext, upserts: list[GroupData], deletes: list[tuple[str, int]],
           problems: Problems) -> tuple[dict[str, GroupInfo], dict[str, GroupData]]:
    """The groups as they will be after the save, and the upserts by group id."""
    after = dict(ctx.before)
    sent: dict[str, GroupData] = {}
    for gid, version in deletes:
        stored = ctx.stored.get(gid)
        if stored is None:
            problems.add(gid, None, "NOT_FOUND", f"Substitute group {gid} not found.")
        elif stored.version != version:
            problems.add(gid, None, "CONFLICT", f"Someone saved substitute group {gid} since it was read.")
        after.pop(gid, None)
    for data in upserts:
        if not _check_group(ctx, data, problems):
            continue
        gid = data.id or f"sg-{uuid4().hex[:12]}"
        codes = _codes(data.codes)
        after[gid] = GroupInfo(gid, data.name.strip(), data.direction, data.note.strip(), codes,
                               data.primary.strip().upper())
        sent[gid] = data
    taken: dict[str, str] = {}
    for g in after.values():
        for code in g.codes:
            if code in taken and (g.id in sent or taken[code] in sent):
                problems.add(g.id, "codes", "SUBSTITUTE_CODE_TAKEN",
                             f"{code} already in the group '{after[taken[code]].name}'.")
            taken.setdefault(code, g.id)
    return after, sent


def _members(groups: dict[str, GroupInfo], ids: set[str]) -> dict[str, Values]:
    return {code: {"group_id": g.id, "is_primary": code == g.primary, "sort_order": i}
            for gid in ids if (g := groups.get(gid)) for i, code in enumerate(g.codes)}


def _group_values(ctx: GroupContext, g: GroupInfo, data: GroupData) -> Values:
    stored = ctx.stored.get(g.id)
    created_by = stored.created_by if stored is not None else (data.created_by.strip() or ctx.user_label)
    return {"name": g.name, "direction": g.direction, "note": g.note, "created_by": created_by[:100]}


def group_changes(ctx: GroupContext, upserts: list[GroupData], deletes: list[tuple[str, int]],
                  problems: Problems) -> tuple[list[Change], GroupDiff]:
    """Changes of the groups and their codes, and how the groups differ."""
    after, sent = _after(ctx, upserts, deletes, problems)
    out: list[Change] = []
    for gid, data in sent.items():
        stored = ctx.stored.get(gid)
        old = None if stored is None else {"name": stored.name, "direction": stored.direction,
                                            "note": stored.note, "created_by": stored.created_by}
        new = _group_values(ctx, after[gid], data)
        if old != new:
            out.append(Change("substitute_group", {"id": gid}, old, new))
    touched = set(sent) | {gid for gid, _v in deletes}
    old_members, new_members = _members(ctx.before, touched), _members(after, touched)
    for code in sorted(old_members.keys() | new_members.keys()):
        old_m, new_m = old_members.get(code), new_members.get(code)
        if old_m != new_m:
            out.append(Change("substitute_member", {"item": code}, old_m, new_m, item=code))
    for gid, _version in deletes:
        if (stored := ctx.stored.get(gid)) is not None:
            out.append(Change("substitute_group", {"id": gid}, {
                "name": stored.name, "direction": stored.direction, "note": stored.note,
                "created_by": stored.created_by}, None))
    return out, GroupDiff(ctx.before, after, touched)


def _check_merges(rows: list[EbomRow], diff: GroupDiff, problems: Problems) -> None:
    seen: dict[tuple[str, str, str], str] = {}
    for r in sorted(rows, key=lambda x: (x.process_code, x.target_code, x.item)):
        gid = diff.family(r.item)
        if gid is None:
            continue
        key = (r.process_code, r.target_code, gid)
        if key in seen:
            problems.add(f"{r.process_code}|{r.target_code}", "codes", "SUBSTITUTE_MERGE_NEEDED",
                         f"{r.target_code} ({r.process_code}) has rows for {seen[key]} and {r.item}: merge "
                         "them into one row first.")
        seen[key] = r.item


def _move_target(diff: GroupDiff, code: str) -> str | None:
    """The primary code a row of ``code`` would move to, when ``code`` left its group; else None."""
    old_gid = diff.family(code, after=False)
    if old_gid is None or len(diff.before[old_gid].codes) < 2 or diff.family(code) == old_gid:
        return None
    primary = diff.after[old_gid].primary if old_gid in diff.after else diff.before[old_gid].primary
    return primary if primary != code else None


def _row_key(r: EbomRow, item: str) -> Values:
    return {"process_code": r.process_code, "target_code": r.target_code, "item": item}


def _moved(r: EbomRow, primary: str) -> list[Change]:
    values = {"qty": r.qty, "note": r.note}
    meta = {"process_code": r.process_code, "target_code": r.target_code}
    return [Change("ebom_row", _row_key(r, r.item), values, None, item=r.item, **meta),
            Change("ebom_row", _row_key(r, primary), None, values, item=primary, **meta)]


async def row_changes(db: AsyncSession, diff: GroupDiff, choices: list[RowChoice],
                      problems: Problems) -> list[Change]:
    """Rows the group change touches: refused merges, and moves chosen for removed codes."""
    codes = diff.codes()
    rows = list(await db.scalars(select(EbomRow).where(EbomRow.item.in_(sorted(codes))))) if codes else []
    _check_merges(rows, diff, problems)
    chosen = {(c.process_code.upper(), c.target_code.upper(), c.item.upper()): c.move for c in choices}
    held = {(r.process_code, r.target_code, r.item) for r in rows}
    out: list[Change] = []
    for r in rows:
        primary = _move_target(diff, r.item)
        if primary is None:
            continue
        key = (r.process_code, r.target_code, r.item)
        if key not in chosen:
            problems.add("|".join(key), "item", "ROW_CHOICE_NEEDED",
                         f"{r.item} leaves its group but is on {r.target_code} ({r.process_code}): move the row "
                         f"to {primary} or keep {r.item}.")
        elif chosen[key] and (r.process_code, r.target_code, primary) in held:
            problems.add("|".join(key), "item", "EXISTS", f"{primary} is already on {r.target_code}.")
        elif chosen[key]:
            out += _moved(r, primary)
    return out
