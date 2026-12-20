"""Targets of a process (docs/plans/ebom-plan.md, sections 2 and 4.5).

A target is where an EBOM row is registered: a machine (the first 10 characters of an EM No), a
unit (the first 12) or an assembly (the 14-character EM No), counting only the EM Nos of the
process. Characters 7-8 of the code give the line, so a machine or unit sits on one line.

Similar targets share a key: the machine name without its line number, then the unit and the
assembly names. It is computed, never stored: a wrong match only makes a wrong suggestion.
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import em_no_code
from procurement_api.models import EbomReqTarget, EbomReqType, EbomRow, Equipment

MACHINE, UNIT, ASSEMBLY = "MACHINE", "UNIT", "ASSEMBLY"
MACHINE_LENGTH, UNIT_LENGTH, ASSEMBLY_LENGTH = 10, 12, 14
LEVEL_OF_LENGTH = {MACHINE_LENGTH: MACHINE, UNIT_LENGTH: UNIT, ASSEMBLY_LENGTH: ASSEMBLY}
SIMILAR_SEPARATOR = " › "


@dataclass(frozen=True)
class Target:
    code: str
    level: str
    #: "#" + floor + line number, from the EM Nos (``equipment.line_id``).
    line_id: str
    machine: str
    unit: str
    assembly: str
    similar_key: str

    @property
    def name(self) -> str:
        """The name of the target's own level."""
        return {MACHINE: self.machine, UNIT: self.unit}.get(self.level, self.assembly)


def level_of(code: str) -> str | None:
    return LEVEL_OF_LENGTH.get(len(code))


def parents(code: str) -> list[str]:
    """The targets above ``code``: its machine, and its unit for an assembly."""
    return [code[:n] for n in (MACHINE_LENGTH, UNIT_LENGTH) if n < len(code)]


def line_of(code: str) -> str:
    """The line of a target, read from its code as ``equipment.line_id`` is; '' when it cannot be."""
    try:
        return em_no_code.line_id(code[6], code[7])
    except (IndexError, ValueError):
        return ""


def related(a: str, b: str) -> bool:
    """One target is the other, or above or below it."""
    return a.startswith(b) or b.startswith(a)


def _norm(text: str) -> str:
    return " ".join(text.split()).lower()


def similar_key(level: str, line_id: str, names: tuple[str, str, str]) -> str:
    """Machine name without its line number (201 of #201, as a whole word), unit, assembly."""
    machine, unit, assembly = names
    number = line_id.lstrip("#")
    if number:
        machine = re.sub(rf"(?<![0-9A-Za-z]){re.escape(number)}(?![0-9A-Za-z])", " ", machine)
    parts = [machine] + ([unit] if level != MACHINE else []) + ([assembly] if level == ASSEMBLY else [])
    return SIMILAR_SEPARATOR.join(_norm(p) for p in parts)


def _most_frequent(names: list[str]) -> str:
    """The name most EM Nos give (the first seen on a tie); empty names do not count."""
    counted = Counter(n for n in names if n)
    if not counted:
        return ""
    best = max(counted.values())
    return next(n for n in names if n and counted[n] == best)


def _target(code: str, line_id: str, names: tuple[str, str, str]) -> Target:
    level = LEVEL_OF_LENGTH[len(code)]
    machine, unit, assembly = names
    unit = unit if level != MACHINE else ""
    assembly = assembly if level == ASSEMBLY else ""
    return Target(code, level, line_id, machine, unit, assembly,
                  similar_key(level, line_id, (machine, unit, assembly)))


def build_targets(equipment: list[Equipment]) -> dict[str, Target]:
    """Every machine, unit and assembly of the given EM Nos (14 characters each)."""
    machines: dict[str, list[str]] = {}
    units: dict[str, list[str]] = {}
    lines: dict[str, str] = {}
    out: dict[str, Target] = {}
    for eq in sorted(equipment, key=lambda e: e.em_no):
        code = eq.em_no.strip().upper()
        if len(code) != ASSEMBLY_LENGTH:
            continue
        machines.setdefault(code[:MACHINE_LENGTH], []).append(eq.machine)
        units.setdefault(code[:UNIT_LENGTH], []).append(eq.unit)
        lines.setdefault(code[:MACHINE_LENGTH], eq.line_id or "")
        out[code] = _target(code, eq.line_id or "", (eq.machine, eq.unit, eq.assembly))
    machine_names = {c: _most_frequent(n) for c, n in machines.items()}
    for code, names in units.items():
        machine = code[:MACHINE_LENGTH]
        out[code] = _target(code, lines[machine], (machine_names[machine], _most_frequent(names), ""))
    for code, name in machine_names.items():
        out[code] = _target(code, lines[code], (name, "", ""))
    # Assemblies carry their machine's and unit's usual names, so similar keys agree.
    for code, t in list(out.items()):
        if t.level == ASSEMBLY:
            m, u = out[code[:MACHINE_LENGTH]], out[code[:UNIT_LENGTH]]
            out[code] = _target(code, t.line_id, (m.machine, u.unit, t.assembly))
    return out


async def used_targets(db: AsyncSession) -> set[tuple[str, str]]:
    """(process, target) of every EBOM row and every target of a required type."""
    rows = await db.execute(select(EbomRow.process_code, EbomRow.target_code).distinct())
    types = await db.execute(select(EbomReqType.process_code, EbomReqTarget.target_code)
                             .join(EbomReqTarget, EbomReqTarget.req_type_id == EbomReqType.id).distinct())
    return {(p, t) for p, t in rows.all()} | {(p, t) for p, t in types.all()}


async def load_targets(db: AsyncSession, process_code: str) -> dict[str, Target]:
    rows = await db.scalars(select(Equipment).where(Equipment.process_code == process_code))
    return build_targets(list(rows.all()))

