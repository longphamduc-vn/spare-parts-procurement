"""Asynchronous repository for runs, step runs, approvals and webhook subscriptions."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import delete, event, func, inspect, select, text, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from opsflow.store.models import (
    ApprovalDecisionRecord,
    Base,
    RunRecord,
    StepRunRecord,
    WebhookSubscriptionRecord,
)

# Columns added after a table was first created: (table, column, SQL type and default).
_ADDED_COLUMNS: tuple[tuple[str, str, str], ...] = (
    ("step_runs", "progress", "JSON"),
    ("runs", "trigger", "VARCHAR(32) NOT NULL DEFAULT 'api'"),
    ("runs", "consumer_id", "VARCHAR(100) NOT NULL DEFAULT ''"),
    ("runs", "actor_id", "VARCHAR(100) NOT NULL DEFAULT ''"),
    ("runs", "actor_name", "VARCHAR(200) NOT NULL DEFAULT ''"),
    ("runs", "action", "VARCHAR(200) NOT NULL DEFAULT ''"),
    ("runs", "screen", "VARCHAR(200) NOT NULL DEFAULT ''"),
)
RUN_META_FIELDS = frozenset({"trigger", "consumer_id", "actor_id", "actor_name", "action", "screen"})

TERMINAL_RUN_STATUSES = frozenset({"success", "failed", "cancelled"})
TERMINAL_STEP_STATUSES = frozenset({"success", "failed", "skipped", "cancelled"})


def _rowcount(result: Any) -> int:
    if isinstance(result, CursorResult):
        return int(result.rowcount or 0)
    return int(getattr(result, "rowcount", 0) or 0)


class RunRepository:
    """Handles CRUD operations for workflow run persistence."""

    def __init__(self, engine_or_url: AsyncEngine | str) -> None:
        if isinstance(engine_or_url, str):
            self.engine = create_async_engine(engine_or_url, echo=False)
            if self.engine.dialect.name == "sqlite":

                @event.listens_for(self.engine.sync_engine, "connect")
                def _sqlite_pragmas(dbapi_conn: Any, _record: Any) -> None:
                    cursor = dbapi_conn.cursor()
                    cursor.execute("PRAGMA journal_mode=WAL")
                    cursor.execute("PRAGMA synchronous=NORMAL")
                    cursor.execute("PRAGMA busy_timeout=5000")
                    cursor.close()
        else:
            self.engine = engine_or_url
        self.session_factory = async_sessionmaker(self.engine, expire_on_commit=False)

    async def init_db(self) -> None:
        """Create database tables if they do not exist; add columns older databases lack."""
        async with self.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

            def _columns(sync_conn: Any) -> dict[str, set[str]]:
                insp = inspect(sync_conn)
                return {t: {c["name"] for c in insp.get_columns(t)} for t in ("runs", "step_runs")}

            have = await conn.run_sync(_columns)
            for table, column, ddl in _ADDED_COLUMNS:
                if column not in have[table]:
                    await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))

    # ------------------------------------------------------------------ runs
    async def create_run(
        self,
        run_id: str,
        workflow_name: str,
        inputs: dict[str, Any] | None = None,
        meta: dict[str, str] | None = None,
    ) -> RunRecord:
        """``meta``: who started it (``RUN_META_FIELDS``: trigger, consumer_id, actor_id...)."""
        fields = {k: str(v)[:200] for k, v in (meta or {}).items() if k in RUN_META_FIELDS and v}
        async with self.session_factory() as session:
            record = RunRecord(
                id=run_id,
                workflow_name=workflow_name,
                status="pending",
                inputs=inputs or {},
                outputs={},
                created_at=datetime.now(UTC),
                **fields,
            )
            session.add(record)
            await session.commit()
            return record

    async def update_run_status(
        self,
        run_id: str,
        status: str,
        outputs: dict[str, Any] | None = None,
        error: dict[str, Any] | None = None,
        clear_error: bool = False,
    ) -> None:
        async with self.session_factory() as session:
            record = await session.get(RunRecord, run_id)
            if record:
                record.status = status
                if status == "running" and not record.started_at:
                    record.started_at = datetime.now(UTC)
                if status in TERMINAL_RUN_STATUSES:
                    record.completed_at = datetime.now(UTC)
                else:
                    record.completed_at = None
                if outputs is not None:
                    record.outputs = outputs
                if clear_error:
                    record.error = None
                if error is not None:
                    record.error = error
                await session.commit()

    async def get_run(self, run_id: str) -> RunRecord | None:
        async with self.session_factory() as session:
            return await session.get(RunRecord, run_id)

    async def list_runs(
        self,
        status: str | None = None,
        workflow_name: str | None = None,
        limit: int = 50,
        offset: int = 0,
        actor: str | None = None,
        trigger: str | None = None,
    ) -> tuple[list[RunRecord], int]:
        """List workflow runs with optional filtering and pagination. ``actor``: part of the
        ssoId or name of the user who started the run."""
        async with self.session_factory() as session:
            query = select(RunRecord)
            count_query = select(func.count(RunRecord.id))

            if actor:
                like = f"%{actor.strip()}%"
                cond = RunRecord.actor_id.ilike(like) | RunRecord.actor_name.ilike(like)
                query = query.where(cond)
                count_query = count_query.where(cond)
            if trigger:
                query = query.where(RunRecord.trigger == trigger)
                count_query = count_query.where(RunRecord.trigger == trigger)

            if status:
                query = query.where(RunRecord.status == status)
                count_query = count_query.where(RunRecord.status == status)
            if workflow_name:
                query = query.where(RunRecord.workflow_name == workflow_name)
                count_query = count_query.where(RunRecord.workflow_name == workflow_name)

            total_result = await session.execute(count_query)
            total = total_result.scalar_one() or 0

            query = query.order_by(RunRecord.created_at.desc()).limit(limit).offset(offset)
            result = await session.execute(query)
            runs = list(result.scalars().all())
            return runs, total

    async def list_runs_by_status(self, statuses: list[str]) -> list[RunRecord]:
        async with self.session_factory() as session:
            result = await session.execute(select(RunRecord).where(RunRecord.status.in_(statuses)))
            return list(result.scalars().all())

    async def mark_interrupted_runs(self, reason: str) -> int:
        """Fail runs left ``pending``/``running`` by a previous process (crash/restart)."""
        now = datetime.now(UTC)
        async with self.session_factory() as session:
            res = await session.execute(
                update(RunRecord)
                .where(RunRecord.status.in_(["pending", "running"]))
                .values(status="failed", completed_at=now, error={"interrupted": reason})
            )
            await session.execute(
                update(StepRunRecord)
                .where(StepRunRecord.status.in_(["pending", "running"]))
                .values(status="cancelled", completed_at=now)
            )
            await session.commit()
            return _rowcount(res)

    # ------------------------------------------------------------- step runs
    async def create_or_update_step_run(
        self,
        run_id: str,
        step_id: str,
        status: str,
        attempt: int = 1,
        latency_ms: int = 0,
        outputs: Any = None,
        error: dict[str, Any] | None = None,
    ) -> StepRunRecord:
        async with self.session_factory() as session:
            stmt = select(StepRunRecord).where(
                StepRunRecord.run_id == run_id, StepRunRecord.step_id == step_id
            )
            result = await session.execute(stmt)
            record = result.scalars().first()

            now = datetime.now(UTC)
            if not record:
                record = StepRunRecord(
                    id=f"steprun_{uuid.uuid4().hex[:12]}",
                    run_id=run_id,
                    step_id=step_id,
                    status=status,
                    attempt=attempt,
                    latency_ms=latency_ms,
                    outputs={"data": outputs} if outputs is not None else None,
                    error=error,
                    started_at=now,
                    completed_at=now if status in TERMINAL_STEP_STATUSES else None,
                )
                session.add(record)
            else:
                if status == "running":
                    # A new attempt (retry / resume) starts a fresh timing window.
                    record.started_at = now
                    record.completed_at = None
                    record.error = None
                    record.progress = None
                record.status = status
                record.attempt = attempt
                record.latency_ms = latency_ms
                if outputs is not None:
                    record.outputs = {"data": outputs}
                if error is not None:
                    record.error = error
                if status in TERMINAL_STEP_STATUSES:
                    record.completed_at = now

            await session.commit()
            return record

    async def update_step_progress(
        self, run_id: str, step_id: str, progress: dict[str, Any]
    ) -> None:
        """Store the live progress of a running step (no-op if the step run is missing)."""
        async with self.session_factory() as session:
            await session.execute(
                update(StepRunRecord)
                .where(StepRunRecord.run_id == run_id, StepRunRecord.step_id == step_id)
                .values(progress=progress)
            )
            await session.commit()

    async def get_step_runs(self, run_id: str) -> list[StepRunRecord]:
        async with self.session_factory() as session:
            stmt = select(StepRunRecord).where(StepRunRecord.run_id == run_id)
            result = await session.execute(stmt)
            return list(result.scalars().all())

    async def cancel_unfinished_step_runs(self, run_id: str) -> None:
        async with self.session_factory() as session:
            await session.execute(
                update(StepRunRecord)
                .where(
                    StepRunRecord.run_id == run_id,
                    StepRunRecord.status.in_(["pending", "running", "waiting_approval"]),
                )
                .values(status="cancelled", completed_at=datetime.now(UTC))
            )
            await session.commit()

    # -------------------------------------------------------------- deletion
    async def delete_run(self, run_id: str) -> bool:
        """Delete a specific run and its associated records."""
        async with self.session_factory() as session:
            await session.execute(delete(StepRunRecord).where(StepRunRecord.run_id == run_id))
            await session.execute(
                delete(ApprovalDecisionRecord).where(ApprovalDecisionRecord.run_id == run_id)
            )
            result = await session.execute(delete(RunRecord).where(RunRecord.id == run_id))
            await session.commit()
            return _rowcount(result) > 0

    async def delete_all_runs(self) -> int:
        """Delete all workflow runs and all associated records."""
        async with self.session_factory() as session:
            await session.execute(delete(StepRunRecord))
            await session.execute(delete(ApprovalDecisionRecord))
            result = await session.execute(delete(RunRecord))
            await session.commit()
            return _rowcount(result)

    # ------------------------------------------------------------- approvals
    async def record_approval_decision(
        self,
        run_id: str,
        step_id: str,
        decision: str,
        decided_by: str,
        comment: str = "",
    ) -> ApprovalDecisionRecord:
        async with self.session_factory() as session:
            rec = ApprovalDecisionRecord(
                id=f"appr_{uuid.uuid4().hex[:16]}",
                run_id=run_id,
                step_id=step_id,
                decision=decision,
                decided_by=decided_by,
                comment=comment[:2000],
                decided_at=datetime.now(UTC),
            )
            session.add(rec)
            await session.commit()
            return rec

    async def get_approval_decisions(self, run_id: str) -> dict[str, dict[str, Any]]:
        """Return the latest decision per step for a run."""
        async with self.session_factory() as session:
            result = await session.execute(
                select(ApprovalDecisionRecord)
                .where(ApprovalDecisionRecord.run_id == run_id)
                .order_by(ApprovalDecisionRecord.decided_at.asc())
            )
            decisions: dict[str, dict[str, Any]] = {}
            for rec in result.scalars().all():
                decisions[rec.step_id] = {
                    "decision": rec.decision,
                    "by": rec.decided_by,
                    "comment": rec.comment,
                    "decided_at": rec.decided_at.isoformat(),
                }
            return decisions

    # -------------------------------------------------------------- webhooks
    async def add_webhook_subscription(
        self, consumer_id: str, target_url: str, event_types: list[str], secret: str
    ) -> WebhookSubscriptionRecord:
        async with self.session_factory() as session:
            rec = WebhookSubscriptionRecord(
                id=f"sub_{uuid.uuid4().hex[:16]}",
                consumer_id=consumer_id,
                target_url=target_url,
                event_types=list(event_types),
                secret=secret,
                degraded=0,
                created_at=datetime.now(UTC),
            )
            session.add(rec)
            await session.commit()
            return rec

    async def list_webhook_subscriptions(
        self, consumer_id: str | None = None
    ) -> list[WebhookSubscriptionRecord]:
        async with self.session_factory() as session:
            stmt = select(WebhookSubscriptionRecord).order_by(
                WebhookSubscriptionRecord.created_at.asc()
            )
            if consumer_id is not None:
                stmt = stmt.where(WebhookSubscriptionRecord.consumer_id == consumer_id)
            result = await session.execute(stmt)
            return list(result.scalars().all())

    async def delete_webhook_subscription(self, sub_id: str, consumer_id: str | None) -> bool:
        async with self.session_factory() as session:
            stmt = delete(WebhookSubscriptionRecord).where(WebhookSubscriptionRecord.id == sub_id)
            if consumer_id is not None:
                stmt = stmt.where(WebhookSubscriptionRecord.consumer_id == consumer_id)
            result = await session.execute(stmt)
            await session.commit()
            return _rowcount(result) > 0

    async def set_webhook_degraded(self, sub_id: str, degraded: bool) -> None:
        async with self.session_factory() as session:
            await session.execute(
                update(WebhookSubscriptionRecord)
                .where(WebhookSubscriptionRecord.id == sub_id)
                .values(degraded=1 if degraded else 0)
            )
            await session.commit()
