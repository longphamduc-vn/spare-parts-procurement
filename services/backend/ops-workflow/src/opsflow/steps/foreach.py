"""Foreach step: parallel or bounded iteration over an item collection."""

import asyncio
import time
from collections.abc import Awaitable, Callable
from typing import Any

from opsflow.core.context import Context
from opsflow.core.logger import dev_log_foreach
from opsflow.core.models import Result
from opsflow.steps.base import Step
from opsflow.steps.registry import create_step, register_step

# Minimum seconds between two progress writes (the last item is always written).
PROGRESS_INTERVAL_SEC = 1.0

ProgressFn = Callable[[str, dict[str, Any]], Awaitable[None]]


class _Progress:
    """Counts finished items and writes {"done", "total", "failed"} at most once a second."""

    def __init__(self, report: ProgressFn | None, step_id: str, total: int) -> None:
        self.report = report if step_id else None
        self.step_id = step_id
        self.total = total
        self.done = 0
        self.failed = 0
        self._last = 0.0

    async def write(self, force: bool = False) -> None:
        if self.report is None:
            return
        now = time.monotonic()
        if not force and now - self._last < PROGRESS_INTERVAL_SEC:
            return
        self._last = now
        try:
            await self.report(
                self.step_id, {"done": self.done, "total": self.total, "failed": self.failed}
            )
        except Exception:  # progress is best effort: never fail the loop for it
            self.report = None

    async def item_finished(self, ok: bool) -> None:
        self.done += 1
        if not ok:
            self.failed += 1
        await self.write(force=self.done == self.total)


@register_step("foreach")
class ForeachStep(Step):
    """Iterates over an array of items, running a sub-step for each item."""

    type = "foreach"

    async def execute(self, config: dict[str, Any], ctx: Context) -> Result:
        items = config.get("items")
        if not items:
            return Result(ok=True, data=[])

        if not isinstance(items, list):
            items = [items]

        concurrency = int(config.get("concurrency", 1))
        on_item_error = config.get("on_item_error", "fail")
        child_step_config = config.get("step")

        dev_log_foreach(items_count=len(items), concurrency=concurrency, on_error=on_item_error)

        if not isinstance(child_step_config, dict):
            return Result(ok=False, meta={"error": "Missing 'step' configuration in foreach"})

        child_type = child_step_config.get("type", "call")
        child_with = child_step_config.get("with", {})

        semaphore = asyncio.Semaphore(concurrency)
        has_error = False
        error_msg = ""
        progress = _Progress(
            ctx.resources.get("step_progress"), str(config.get("_step_id") or ""), len(items)
        )
        await progress.write(force=True)

        async def _run_item(idx: int, item: Any) -> Any:
            nonlocal has_error, error_msg
            async with semaphore:
                child_ctx = ctx.with_item(item)
                interpolated_with = child_ctx.interpolate(child_with)
                runner = create_step(child_type)
                ok = False

                try:
                    res = await runner.execute(interpolated_with, child_ctx)
                    if not res.ok:
                        if on_item_error == "fail":
                            has_error = True
                            error_msg = res.error.message if res.error else "Child step failed"
                            return None
                        return None
                    ok = True
                    return res.data
                except Exception as exc:
                    if on_item_error == "fail":
                        has_error = True
                        error_msg = str(exc)
                    return None
                finally:
                    await progress.item_finished(ok)

        tasks = [_run_item(i, it) for i, it in enumerate(items)]
        completed_outputs = await asyncio.gather(*tasks)

        if has_error and on_item_error == "fail":
            return Result(ok=False, meta={"error": f"Foreach item failure: {error_msg}"})

        final_outputs = [out for out in completed_outputs if out is not None]
        return Result(ok=True, data=_collect(final_outputs, config))


def _collect(outputs: list[Any], config: dict[str, Any]) -> list[Any]:
    """Shape child results (one dict of datasets per item) into flat rows.

    * ``collect_rows: ds_List`` - every row of that dataset from every child, in one list.
    * ``merge_first_rows: [ds_Item, ds_Inv]`` - one row per child: the first row of each
      dataset merged (on a repeated column the earlier dataset wins).
    Without either option the raw child results are returned.
    """
    collect_rows = config.get("collect_rows")
    merge_first = config.get("merge_first_rows")
    if collect_rows:
        return _all_rows(outputs, collect_rows)
    if merge_first:
        return _merged_first_rows(outputs, [merge_first] if isinstance(merge_first, str) else list(merge_first))
    return outputs


def _all_rows(outputs: list[Any], dataset: str) -> list[Any]:
    rows: list[Any] = []
    for out in outputs:
        ds = out.get(dataset) if isinstance(out, dict) else None
        if isinstance(ds, list):
            rows.extend(r for r in ds if isinstance(r, dict))
    return rows


def _merged_first_rows(outputs: list[Any], names: list[str]) -> list[Any]:
    merged_rows: list[Any] = []
    for out in outputs:
        if not isinstance(out, dict):
            continue
        row: dict[str, Any] = {}
        for name in names:
            ds = out.get(name)
            if isinstance(ds, list) and ds and isinstance(ds[0], dict):
                for k, v in ds[0].items():
                    row.setdefault(k, v)
        if row:
            merged_rows.append(row)
    return merged_rows
