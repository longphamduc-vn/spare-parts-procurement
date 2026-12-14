"""Join step: relational joins between collections."""

from typing import Any

from opsflow.core.context import Context
from opsflow.core.logger import dev_log_join
from opsflow.core.models import Result
from opsflow.steps.base import Step
from opsflow.steps.registry import register_step


@register_step("join")
class JoinStep(Step):
    """Performs inner, left, or outer join between two lists of dicts."""

    type = "join"

    async def execute(self, config: dict[str, Any], ctx: Context) -> Result:
        left = config.get("left") or []
        right = config.get("right") or []
        on_key = config.get("on")
        how = config.get("how", "inner")

        if not isinstance(left, list) or not isinstance(right, list) or not on_key:
            return Result(ok=True, data=[])

        left_key = on_key[0] if isinstance(on_key, list) else on_key
        right_key = on_key[1] if isinstance(on_key, list) else on_key

        joined = _join_rows(left, right, left_key, right_key, how)

        dev_log_join(
            left_count=len(left),
            right_count=len(right),
            on_key=on_key,
            how=how,
            result_count=len(joined),
        )

        return Result(ok=True, data=joined)


def _join_rows(left: list[Any], right: list[Any], left_key: Any, right_key: Any, how: str) -> list[dict[str, Any]]:
    """Rows of ``left`` merged with the ``right`` rows of the same key (inner, left or outer)."""
    right_map: dict[Any, list[dict[str, Any]]] = {}
    for r_item in right:
        if isinstance(r_item, dict):
            right_map.setdefault(r_item.get(right_key), []).append(r_item)

    matched_right_keys: set[Any] = set()
    joined: list[dict[str, Any]] = []
    for l_item in left:
        if not isinstance(l_item, dict):
            continue
        k = l_item.get(left_key)
        if k in right_map:
            matched_right_keys.add(k)
            joined.extend({**l_item, **r_item} for r_item in right_map[k])
        elif how in ("left", "outer"):
            joined.append(dict(l_item))

    if how == "outer":
        joined.extend(
            dict(r_item) for r_item in right
            if isinstance(r_item, dict) and r_item.get(right_key) not in matched_right_keys
        )
    return joined
