"""DbUpsert and Notify steps."""

from typing import Any

from opsflow.core.context import Context
from opsflow.core.logger import dev_log_db_upsert, dev_log_notify
from opsflow.core.models import ErrorInfo, Result
from opsflow.steps.base import Step
from opsflow.steps.registry import register_step


@register_step("db_upsert")
class DbUpsertStep(Step):
    """Upserts rows into internal or target database table."""

    type = "db_upsert"

    async def execute(self, config: dict[str, Any], ctx: Context) -> Result:
        table = str(config.get("table") or "").strip()
        keys = config.get("key", [])
        if isinstance(keys, str):
            keys = [k.strip() for k in keys.split(",") if k.strip()]
        rows = config.get("rows", [])
        if rows is None:
            rows = []
        if not isinstance(rows, list):
            rows = [rows]

        if not table:
            return Result(
                ok=False,
                error=ErrorInfo(
                    kind="validation",
                    code="MISSING_TABLE",
                    message="db_upsert requires a table (target dataset name)",
                    retryable=False,
                ),
            )
        if not keys:
            return Result(
                ok=False,
                error=ErrorInfo(
                    kind="validation",
                    code="MISSING_KEY",
                    message=f"db_upsert into {table} requires key column(s)",
                    retryable=False,
                ),
            )

        storage = ctx.resources.get("read_models")
        persisted = False
        saved_count = len(rows)
        if storage is not None and rows:
            saved_count = await storage.upsert_records(
                dataset=table, source_run_id=ctx.run_id, records=rows, keys=list(keys)
            )
            persisted = True

        dev_log_db_upsert(table=table, keys=keys, row_count=saved_count)
        return Result(
            ok=True,
            data={"table": table, "upserted": saved_count, "keys": keys, "persisted": persisted},
            meta={"table": table, "count": saved_count},
        )


@register_step("notify")
class NotifyStep(Step):
    """Sends notification to a channel or message sink."""

    type = "notify"

    async def execute(self, config: dict[str, Any], ctx: Context) -> Result:
        channel = config.get("channel", "default")
        message = config.get("message", "")
        dev_log_notify(channel=channel, message=message)
        # Simulated alert delivery
        return Result(
            ok=True,
            data={"channel": channel, "message": message, "delivered": True},
            meta={"channel": channel},
        )
