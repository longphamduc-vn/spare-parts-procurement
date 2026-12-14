"""Read models storage: exposes stable queryable datasets for consumers.

Datasets support three write modes:

* ``snapshot`` (default for ``publish``) - the dataset is atomically replaced by
  the rows of the latest successful run, so consumers always see current state.
* ``append`` - rows are appended (history / event-log style datasets).
* ``upsert`` - rows are merged by a business key (used by ``db_upsert`` steps).
"""

from __future__ import annotations

import itertools
import json
import threading
import time
import uuid
from datetime import UTC, datetime
from typing import Any, Literal

from sqlalchemy import JSON, DateTime, String, delete, inspect, select, text
from sqlalchemy.orm import Mapped, mapped_column

from opsflow.store.models import Base
from opsflow.store.repository import RunRepository

WriteMode = Literal["snapshot", "append", "upsert"]

_id_lock = threading.Lock()
_id_counter = itertools.count()


def _new_record_id() -> str:
    """Return a unique, lexicographically time-ordered record id."""
    with _id_lock:
        seq = next(_id_counter) % 1_000_000
    return f"rec_{int(time.time() * 1000):016d}_{seq:06d}_{uuid.uuid4().hex[:6]}"


def _row_key(row: dict[str, Any], keys: list[str]) -> str:
    return json.dumps([row.get(k) for k in keys], default=str, ensure_ascii=False)


class PublishedRecordModel(Base):
    """Database table for published dataset rows exposed to consumers."""

    __tablename__ = "read_model_records"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    dataset: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    source_run_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    row_key: Mapped[str | None] = mapped_column(String(512), index=True, nullable=True)
    data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


def _normalize_rows(records: Any) -> list[dict[str, Any]]:
    if records is None:
        return []
    if isinstance(records, dict):
        return [records]
    if isinstance(records, list):
        return [r if isinstance(r, dict) else {"value": r} for r in records]
    return [{"value": records}]


class ReadModelStorage:
    """Manages publishing, querying, and schema inspection for consumer read models."""

    def __init__(self, repository: RunRepository) -> None:
        self.repository = repository
        self.session_factory = repository.session_factory

    async def init_tables(self) -> None:
        """Ensure read model tables exist and older databases get new columns."""
        async with self.repository.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

            def _missing_columns(sync_conn: Any) -> list[str]:
                cols = {c["name"] for c in inspect(sync_conn).get_columns("read_model_records")}
                return [c for c in ("row_key",) if c not in cols]

            for col in await conn.run_sync(_missing_columns):
                await conn.execute(
                    text(f"ALTER TABLE read_model_records ADD COLUMN {col} VARCHAR(512)")
                )

    async def save_published_dataset(
        self,
        dataset: str,
        source_run_id: str,
        records: Any,
        mode: WriteMode = "append",
        keys: list[str] | None = None,
    ) -> int:
        """Persist dataset rows using the requested write mode. Returns rows written."""
        if mode == "upsert":
            return await self.upsert_records(dataset, source_run_id, records, keys or [])

        rows = _normalize_rows(records)
        now = datetime.now(UTC)
        async with self.session_factory() as session:
            if mode == "snapshot":
                await session.execute(
                    delete(PublishedRecordModel).where(PublishedRecordModel.dataset == dataset)
                )
            for row in rows:
                session.add(
                    PublishedRecordModel(
                        id=_new_record_id(),
                        dataset=dataset,
                        source_run_id=source_run_id,
                        row_key=None,
                        data=row,
                        synced_at=now,
                    )
                )
            await session.commit()
        return len(rows)

    async def upsert_records(
        self,
        dataset: str,
        source_run_id: str,
        records: Any,
        keys: list[str],
    ) -> int:
        """Insert or update rows identified by ``keys``."""
        if not keys:
            raise ValueError(f"Upsert into dataset '{dataset}' requires at least one key column")
        rows = _normalize_rows(records)
        now = datetime.now(UTC)
        async with self.session_factory() as session:
            # Deduplicate within the batch: last row for a key wins.
            by_key: dict[str, dict[str, Any]] = {}
            for row in rows:
                by_key[_row_key(row, keys)] = row

            existing: dict[str, PublishedRecordModel] = {}
            key_list = list(by_key)
            for chunk_start in range(0, len(key_list), 500):
                chunk = key_list[chunk_start : chunk_start + 500]
                result = await session.execute(
                    select(PublishedRecordModel).where(
                        PublishedRecordModel.dataset == dataset,
                        PublishedRecordModel.row_key.in_(chunk),
                    )
                )
                for rec in result.scalars().all():
                    if rec.row_key is not None:
                        existing[rec.row_key] = rec

            for rk, row in by_key.items():
                found = existing.get(rk)
                if found is not None:
                    found.data = row
                    found.source_run_id = source_run_id
                    found.synced_at = now
                else:
                    session.add(
                        PublishedRecordModel(
                            id=_new_record_id(),
                            dataset=dataset,
                            source_run_id=source_run_id,
                            row_key=rk,
                            data=row,
                            synced_at=now,
                        )
                    )
            await session.commit()
        return len(by_key)

    async def query_dataset(
        self,
        dataset: str,
        limit: int = 50,
        cursor: str | None = None,
    ) -> tuple[list[dict[str, Any]], str | None, int]:
        """Query published dataset records with cursor-based pagination.

        Returns (items, next_cursor, total_returned).
        """
        limit = max(1, min(limit, 1000))
        async with self.session_factory() as session:
            stmt = select(PublishedRecordModel).where(PublishedRecordModel.dataset == dataset)
            if cursor:
                stmt = stmt.where(PublishedRecordModel.id > cursor)

            stmt = stmt.order_by(PublishedRecordModel.id.asc()).limit(limit + 1)
            result = await session.execute(stmt)
            rows = list(result.scalars().all())

            has_more = len(rows) > limit
            items_to_return = rows[:limit]
            next_cursor = items_to_return[-1].id if has_more and items_to_return else None

            formatted_items = []
            for r in items_to_return:
                item_data = dict(r.data)
                item_data["_id"] = r.id
                item_data["_source_run_id"] = r.source_run_id
                item_data["_synced_at"] = r.synced_at.isoformat()
                formatted_items.append(item_data)

            return formatted_items, next_cursor, len(formatted_items)

    async def list_datasets(self) -> list[dict[str, Any]]:
        """Return dataset names with row counts and last sync time."""
        from sqlalchemy import func

        async with self.session_factory() as session:
            result = await session.execute(
                select(
                    PublishedRecordModel.dataset,
                    func.count(PublishedRecordModel.id),
                    func.max(PublishedRecordModel.synced_at),
                ).group_by(PublishedRecordModel.dataset)
            )
            return [
                {
                    "dataset": name,
                    "row_count": int(count),
                    "last_synced_at": last.isoformat() if last else None,
                }
                for name, count, last in result.all()
            ]

    async def get_dataset_schema(self, dataset: str) -> dict[str, str]:
        """Inspect and return inferred column names and types for a published dataset."""
        async with self.session_factory() as session:
            stmt = (
                select(PublishedRecordModel)
                .where(PublishedRecordModel.dataset == dataset)
                .order_by(PublishedRecordModel.synced_at.desc())
                .limit(5)
            )
            result = await session.execute(stmt)
            sample_records = result.scalars().all()

        if not sample_records:
            return {"status": "empty_dataset"}

        inferred: dict[str, str] = {
            "_id": "string",
            "_source_run_id": "string",
            "_synced_at": "datetime",
        }
        for rec in sample_records:
            for k, v in rec.data.items():
                if k not in inferred:
                    if isinstance(v, bool):
                        inferred[k] = "boolean"
                    elif isinstance(v, int):
                        inferred[k] = "integer"
                    elif isinstance(v, float):
                        inferred[k] = "number"
                    elif isinstance(v, (list, tuple)):
                        inferred[k] = "array"
                    elif isinstance(v, dict):
                        inferred[k] = "object"
                    else:
                        inferred[k] = "string"

        return inferred
