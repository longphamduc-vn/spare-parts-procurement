"""Request and answer bodies of ``/api/v1/ebom`` (``ebom.py``; docs/plans/ebom-plan.md, section 7)."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

Reason = Literal["INITIAL", "IMPROVEMENT", "MODEL_CHANGE", "REPLACEMENT", "CORRECTION", "REMOVED"]
MAX_ITEMS = 5000
CODE = 50
TARGET = 14
NOTE = 1000


class _Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------- answers


class TargetOut(_Out):
    code: str
    level: Literal["MACHINE", "UNIT", "ASSEMBLY"]
    line_id: str
    machine: str
    unit: str
    assembly: str
    #: The name of its own level.
    name: str
    #: Equal for similar targets: machine name without its line number, unit, assembly.
    similar_key: str


class ItemInfoOut(_Out):
    item: str
    #: In the item catalogue.
    known: bool
    desc: str
    catalog_group: str
    maker: str
    model: str
    stop_po: bool
    disuse: bool
    onhand: float | None
    available: float | None
    part_group_id: int | None
    models: list[str]
    substitute_group_id: str | None


class ProcessCodeOut(_Out):
    item: str
    note: str
    #: Rows of the process with the code or one of its substitute codes; 0: still to place.
    placed: int
    updated_at: datetime
    updated_by: str


class RowOut(_Out):
    target_code: str
    item: str
    qty: int
    note: str
    #: False: the code's models are not planned on the target's line (shown dimmed, not counted).
    effective: bool
    updated_at: datetime
    updated_by: str


class ReqTargetOut(_Out):
    target_code: str
    met: bool


class ReqTypeOut(_Out):
    id: int
    name: str
    note: str
    #: ``catalog_group_id`` of its categories.
    categories: list[str]
    part_groups: list[int]
    targets: list[ReqTargetOut]
    updated_at: datetime
    updated_by: str


class SubstituteGroupOut(_Out):
    id: str
    name: str
    direction: str
    note: str
    codes: list[str]
    primary: str


class ProcessEbomOut(_Out):
    process: str
    targets: list[TargetOut]
    #: Line -> models planned on it for the process.
    planned: dict[str, list[str]]
    codes: list[ProcessCodeOut]
    rows: list[RowOut]
    req_types: list[ReqTypeOut]
    #: Every code shown, and the codes of their substitute groups.
    items: list[ItemInfoOut]
    substitute_groups: list[SubstituteGroupOut]


class ItemsOut(_Out):
    items: list[ItemInfoOut]


class PartCodeOut(ItemInfoOut):
    targets: int
    processes: list[str]
    process_code: bool
    part_updated_at: datetime | None


class SubstituteGroupFullOut(SubstituteGroupOut):
    #: Name it when saving or deleting the group.
    version: int
    created_by: str
    updated_at: datetime | None
    updated_by: str


class ModelOut(_Out):
    model_code: str
    #: Lines planning it, and lines keeping it without a plan; none: on no line.
    lines: list[str]
    idle_lines: list[str]


class PartsOut(_Out):
    codes: list[PartCodeOut]
    substitute_groups: list[SubstituteGroupFullOut]
    models: list[ModelOut]


class PartMemberOut(_Out):
    item: str
    updated_at: datetime


class PartGroupOut(_Out):
    id: int
    name: str
    category: str
    note: str
    codes: list[PartMemberOut]
    targets: int
    required_types: int
    updated_at: datetime
    updated_by: str


class PartGroupsOut(_Out):
    items: list[PartGroupOut]


class CategoryOut(_Out):
    catalog_group_id: str
    name: str


class CategoriesOut(_Out):
    items: list[CategoryOut]


class EffectsOut(_Out):
    targets: int
    lines: list[str]
    processes: list[str]


class ProblemOut(_Out):
    key: str
    field: str | None
    code: str
    message: str


class SaveOut(_Out):
    #: None for a dry run or when nothing changed.
    save_id: str | None
    changes: int
    warnings: list[ProblemOut]
    effects: EffectsOut


class ChangeOut(_Out):
    entity: str
    entity_key: str
    process_code: str
    target_code: str
    item: str
    old_value: dict[str, Any] | None
    new_value: dict[str, Any] | None


class SaveViewOut(_Out):
    id: str
    changed_by: str
    changed_by_name: str
    changed_at: datetime
    reason: str
    note: str
    undo_of: str | None
    undone_by: str | None
    changes: list[ChangeOut]
    change_count: int


class HistoryOut(_Out):
    items: list[SaveViewOut]
    total: int


class EbomProgressLineOut(_Out):
    code: str
    level: str
    line_id: str
    machine: str
    unit: str
    assemblies: int
    assemblies_with_codes: int
    required_attached: int
    required_met: int
    missing_types: list[str]
    coarse_rows: int
    differs: list[str]
    updated_at: datetime | None


class EbomProgressOut(_Out):
    process: str
    level: str
    lines: list[EbomProgressLineOut]
    codes: int
    codes_not_placed: int


# ---------------------------------------------------------------- requests


class _Save(BaseModel):
    reason: Reason
    note: str = Field("", max_length=NOTE)
    #: Check and answer the effects and warnings without saving.
    dry_run: bool = False


class RowIn(BaseModel):
    target_code: str = Field(..., max_length=TARGET)
    item: str = Field(..., max_length=CODE)
    qty: int = Field(..., ge=1, le=1_000_000)
    note: str = Field("", max_length=NOTE)
    #: As read; null: a new row.
    updated_at: str | None = None


class RowKeyIn(BaseModel):
    target_code: str = Field(..., max_length=TARGET)
    item: str = Field(..., max_length=CODE)


class CodeIn(BaseModel):
    item: str = Field(..., max_length=CODE)
    note: str = Field("", max_length=NOTE)
    updated_at: str | None = None


class ReqTypeIn(BaseModel):
    #: null: a new type.
    id: int | None = None
    name: str = Field(..., max_length=100)
    note: str = Field("", max_length=NOTE)
    categories: list[str] = Field(default_factory=list, max_length=200)
    part_groups: list[int] = Field(default_factory=list, max_length=200)
    targets: list[str] = Field(default_factory=list, max_length=MAX_ITEMS)
    updated_at: str | None = None


class ProcessSaveIn(_Save):
    rows: list[RowIn] = Field(default_factory=list, max_length=MAX_ITEMS)
    row_deletes: list[RowKeyIn] = Field(default_factory=list, max_length=MAX_ITEMS)
    codes: list[CodeIn] = Field(default_factory=list, max_length=MAX_ITEMS)
    code_deletes: list[str] = Field(default_factory=list, max_length=MAX_ITEMS)
    req_types: list[ReqTypeIn] = Field(default_factory=list, max_length=200)
    req_type_deletes: list[int] = Field(default_factory=list, max_length=200)


class PartGroupIn(BaseModel):
    #: null: a new group.
    id: int | None = None
    name: str = Field(..., max_length=100)
    category: str = Field("", max_length=100)
    note: str = Field("", max_length=NOTE)
    updated_at: str | None = None


class ItemPartIn(BaseModel):
    item: str = Field(..., max_length=CODE)
    #: Name of the part group, as it will be after the save (a group created in it too).
    group: str = Field(..., max_length=100)
    #: As read; null when the code had no part group.
    updated_at: str | None = None


class ItemModelIn(BaseModel):
    item: str = Field(..., max_length=CODE)
    model_code: str = Field(..., max_length=100)


class SubstituteGroupIn(BaseModel):
    #: null: a new group, its id given by the server.
    id: str | None = Field(None, max_length=80)
    name: str = Field(..., max_length=200)
    primary: str = Field(..., max_length=CODE)
    codes: list[str] = Field(..., max_length=200)
    direction: Literal["TWO_WAY", "ONE_WAY"] = "TWO_WAY"
    note: str = Field("", max_length=NOTE)
    #: The version read; null: a new group.
    version: int | None = None


class GroupDeleteIn(BaseModel):
    id: str = Field(..., max_length=80)
    version: int


class RowChoiceIn(BaseModel):
    """For a row holding a code that leaves its substitute group."""

    process_code: str = Field(..., max_length=20)
    target_code: str = Field(..., max_length=TARGET)
    item: str = Field(..., max_length=CODE)
    action: Literal["MOVE_TO_PRIMARY", "KEEP"]


class PartsSaveIn(_Save):
    part_groups: list[PartGroupIn] = Field(default_factory=list, max_length=MAX_ITEMS)
    part_group_deletes: list[int] = Field(default_factory=list, max_length=MAX_ITEMS)
    item_parts: list[ItemPartIn] = Field(default_factory=list, max_length=MAX_ITEMS)
    item_part_deletes: list[str] = Field(default_factory=list, max_length=MAX_ITEMS)
    model_adds: list[ItemModelIn] = Field(default_factory=list, max_length=MAX_ITEMS)
    model_removes: list[ItemModelIn] = Field(default_factory=list, max_length=MAX_ITEMS)
    substitute_groups: list[SubstituteGroupIn] = Field(default_factory=list, max_length=MAX_ITEMS)
    substitute_group_deletes: list[GroupDeleteIn] = Field(default_factory=list, max_length=MAX_ITEMS)
    row_choices: list[RowChoiceIn] = Field(default_factory=list, max_length=MAX_ITEMS)


class ImportLineIn(BaseModel):
    item: str = Field(..., max_length=CODE)
    #: Part group name; empty: the code's part group is left as it is.
    group: str = Field("", max_length=100)
    #: Category of the part group; empty: as stored, else the EMS catalog group of its first code.
    category: str = Field("", max_length=100)
    models: list[str] = Field(default_factory=list, max_length=50)


class CodeImportIn(_Save):
    lines: list[ImportLineIn] = Field(..., min_length=1, max_length=MAX_ITEMS)


class UndoIn(BaseModel):
    note: str = Field("", max_length=NOTE)
    dry_run: bool = False
