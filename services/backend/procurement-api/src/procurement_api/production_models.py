"""Production models (design v7 ``production_model``): a model made on a line for a process, with a
flag for whether it has a production plan. The line is a value of ``equipment.line_id`` and the
process one its machines run (checked on save, no foreign key on the line).

Settings › Models saves them in batches: rows to add or change (only ``is_planned`` changes on a
stored row) and keys to delete, all or nothing; a rejected batch answers 422 ``MODELS_INVALID``
with ``errors: [{key, field, code, message}]``.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.errors import AppError
from procurement_api.models import Equipment, Process, ProductionModel

MODEL_MAX = 100


@dataclass(frozen=True)
class ModelKey:
    line_id: str
    process_code: str
    model_code: str

    @property
    def text(self) -> str:
        """How the web names a row: ``line|process|model``."""
        return f"{self.line_id}|{self.process_code}|{self.model_code}"

    @classmethod
    def parse(cls, text: str) -> ModelKey:
        line, _, rest = text.partition("|")
        process, _, model = rest.partition("|")
        return cls(line.strip(), process.strip().upper(), model.strip())


@dataclass(frozen=True)
class ModelData:
    key: ModelKey
    is_planned: bool = True


@dataclass
class _Errors:
    items: list[dict[str, str]] = field(default_factory=list)

    def add(self, key: str, field_name: str, code: str, message: str) -> None:
        self.items.append({"key": key, "field": field_name, "code": code, "message": message})


async def list_models(db: AsyncSession) -> list[ProductionModel]:
    stmt = select(ProductionModel).order_by(ProductionModel.line_id, ProductionModel.process_code, ProductionModel.model_code)
    return list(await db.scalars(stmt))


async def _line_processes(db: AsyncSession) -> dict[str, set[str]]:
    """The processes the machines of each line run."""
    out: dict[str, set[str]] = defaultdict(set)
    for line_id, process in await db.execute(select(Equipment.line_id, Equipment.process_code).where(Equipment.line_id.is_not(None))):
        if line_id:
            out[line_id].add(process or "")
    return out


def _check_row(row: ModelData, lines: dict[str, set[str]], processes: set[str], errors: _Errors) -> None:
    k = row.key
    if not k.model_code:
        errors.add(k.text, "model_code", "MODEL_REQUIRED", "Type the model.")
    elif len(k.model_code) > MODEL_MAX:
        errors.add(k.text, "model_code", "MODEL_TOO_LONG", f"A model has at most {MODEL_MAX} characters.")
    if k.line_id not in lines:
        errors.add(k.text, "line_id", "LINE_UNKNOWN", f"No machine is on line {k.line_id or '—'}.")
    elif k.process_code not in processes:
        errors.add(k.text, "process_code", "PROCESS_UNKNOWN", f"Process {k.process_code or '—'} is not in Settings › Processes.")
    elif k.process_code not in lines[k.line_id]:
        errors.add(k.text, "process_code", "PROCESS_NOT_ON_LINE", f"No machine of line {k.line_id} runs {k.process_code}.")


async def save_batch(db: AsyncSession, upserts: list[ModelData], deletes: list[ModelKey], user: str) -> None:
    """Checks every row first; saves all of them, or none."""
    errors = _Errors()
    lines = await _line_processes(db)
    processes = set(await db.scalars(select(Process.code)))
    seen: set[ModelKey] = set()
    for row in upserts:
        _check_row(row, lines, processes, errors)
        if row.key in seen:
            errors.add(row.key.text, "model_code", "DUPLICATE", "The same model is twice for this line and process.")
        seen.add(row.key)
    if errors.items:
        raise AppError(f"{len(errors.items)} problem(s) in the models; nothing was saved.",
                       code="MODELS_INVALID", status_code=422, extra={"errors": errors.items})
    # A key both deleted and saved is a save: the row stays.
    for key in (k for k in deletes if k not in seen):
        stored = await db.get(ProductionModel, (key.line_id, key.process_code, key.model_code))
        if stored is not None:
            await db.delete(stored)
    for row in upserts:
        k = row.key
        stored = await db.get(ProductionModel, (k.line_id, k.process_code, k.model_code))
        if stored is None:
            db.add(ProductionModel(line_id=k.line_id, process_code=k.process_code, model_code=k.model_code,
                                   is_planned=row.is_planned, updated_by=user))
        elif stored.is_planned != row.is_planned:
            stored.is_planned, stored.updated_by = row.is_planned, user
    await db.commit()
