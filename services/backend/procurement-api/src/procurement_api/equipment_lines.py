"""The lines (design v7): no table of their own, a line is a value of ``equipment.line_id``. What a
line runs and who works on it follow from its machines; the models it makes are ``production_model``
rows (line, process, model), edited in Settings › Models (``production_models``).
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import em_no_code
from procurement_api.models import Equipment, ProductionModel


@dataclass
class LineInfo:
    id: str
    factory_id: str = ""
    floor: str = ""
    processes: list[str] = field(default_factory=list)
    teams: list[str] = field(default_factory=list)
    equipment: int = 0
    models: list[str] = field(default_factory=list)


def _add(values: list[str], value: str | None) -> None:
    if value and value not in values:
        values.append(value)


async def list_lines(db: AsyncSession) -> list[LineInfo]:
    """Every line of the machines, with the processes and teams of its machines and its models."""
    lines: dict[str, LineInfo] = {}
    for em in await db.scalars(select(Equipment).where(Equipment.line_id.is_not(None)).order_by(Equipment.em_no)):
        line_id = em.line_id or ""
        info = lines.get(line_id)
        if info is None:
            parts = em_no_code.derived(em.em_no)
            info = lines[line_id] = LineInfo(id=line_id, factory_id=parts["factory"], floor=parts["floor"])
        info.equipment += 1
        _add(info.processes, em.process_code)
        _add(info.teams, em.team_code)
    models: dict[str, list[str]] = defaultdict(list)
    for m in await db.scalars(select(ProductionModel).order_by(ProductionModel.model_code)):
        _add(models[m.line_id], m.model_code)
    for info in lines.values():
        info.processes.sort()
        info.teams.sort()
        info.models = models.get(info.id, [])
    return sorted(lines.values(), key=lambda x: x.id)

