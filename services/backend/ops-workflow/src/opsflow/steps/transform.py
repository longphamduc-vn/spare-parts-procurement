"""Transform step: data transformation using JMESPath, value mappings and per-row computed fields."""

import json
import math
from typing import Any

import jmespath
from simpleeval import EvalWithCompoundTypes  # type: ignore[import-untyped]

from opsflow.core.context import Context
from opsflow.core.logger import dev_log_transform
from opsflow.core.models import Result
from opsflow.steps.base import Step
from opsflow.steps.registry import register_step


def _apply_mappings(data: Any, mappings: dict[str, dict[str, Any]]) -> Any:
    """Apply dictionary value mappings recursively to transformed data."""
    if isinstance(data, list):
        return [_apply_mappings(item, mappings) for item in data]
    elif isinstance(data, dict):
        mapped = dict(data)
        for field, mapping in mappings.items():
            if field in mapped:
                orig_val = str(mapped[field])
                if orig_val in mapping:
                    mapped[field] = mapping[orig_val]
        return mapped
    return data


def _num(value: Any, default: float = 0) -> float:
    """Number from EMS text ("5.46688", "", None, "1,200") or the default."""
    if value is None or isinstance(value, bool):
        return default
    if isinstance(value, (int, float)):
        return value
    text = str(value).strip().replace(",", "")
    if not text:
        return default
    try:
        number = float(text)
    except ValueError:
        return default
    return int(number) if number.is_integer() else number


def _blank(value: Any) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def _flag(value: Any) -> bool:
    """EMS Y/N style flag."""
    return str(value).strip().upper() in ("Y", "YES", "TRUE", "1")


def _coalesce(*values: Any) -> Any:
    for v in values:
        if not _blank(v):
            return v
    return None


def _ceil_to(value: Any, step: Any) -> float:
    """Round up to a multiple of step (e.g. order quantity to MOQ)."""
    v, s = _num(value), _num(step, 1) or 1
    if v <= 0:
        return 0
    result = math.ceil(v / s) * s
    return int(result) if float(result).is_integer() else result


COMPUTE_FUNCTIONS: dict[str, Any] = {
    "num": _num,
    "blank": _blank,
    "flag": _flag,
    "coalesce": _coalesce,
    "ceil_to": _ceil_to,
    "ceil": math.ceil,
    "floor": math.floor,
    "round": round,
    "abs": abs,
    "max": max,
    "min": min,
    "str": str,
    "len": len,
}


def _compute_rows(data: Any, compute: dict[str, str], variables: dict[str, Any]) -> Any:
    """Add computed fields to each row, in declaration order (later fields may use earlier ones).

    Expressions run in simpleeval (no eval, no attribute access to Python internals).
    Names resolve to the row's fields, then to ``vars``; unknown names are ``None``.
    """
    rows = data if isinstance(data, list) else [data]
    out: list[Any] = []
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            out.append(row)
            continue
        current = dict(row)

        def _name(node: Any, current: dict[str, Any] = current) -> Any:
            if node.id in current:
                return current[node.id]
            if node.id in variables:
                return variables[node.id]
            if node.id in ("True", "False", "None"):
                return {"True": True, "False": False, "None": None}[node.id]
            return None

        evaluator = EvalWithCompoundTypes(names=_name, functions=COMPUTE_FUNCTIONS)
        for field, expression in compute.items():
            try:
                current[field] = evaluator.eval(str(expression))
            except Exception as exc:
                key = current.get("item_code", index)
                raise ValueError(f"compute '{field}' failed for row {key}: {exc}") from exc
        out.append(current)
    return out if isinstance(data, list) else out[0]


def _distinct(data: Any) -> Any:
    """A list without repeated values (first one kept, order unchanged); other data as is."""
    if not isinstance(data, list):
        return data
    seen: set[str] = set()
    out: list[Any] = []
    for value in data:
        key = json.dumps(value, sort_keys=True, default=str)
        if key not in seen:
            seen.add(key)
            out.append(value)
    return out


@register_step("transform")
class TransformStep(Step):
    """Executes data query and transformation using JMESPath.

    Optional ``compute`` adds per-row fields from safe expressions (arithmetic,
    comparisons, ``x if c else y`` and the helpers in COMPUTE_FUNCTIONS); ``vars``
    passes constants such as inputs into those expressions. ``distinct: true`` drops
    repeated values from the resulting list (last, after mappings and compute).
    """

    type = "transform"

    async def execute(self, config: dict[str, Any], ctx: Context) -> Result:
        raw_input = config.get("input")
        expression = config.get("expression", "@")
        mappings = config.get("mappings") or {}
        compute = config.get("compute") or {}
        variables = config.get("vars") or {}

        try:
            # Query with jmespath
            transformed = jmespath.search(expression, raw_input)
            if mappings and isinstance(mappings, dict):
                transformed = _apply_mappings(transformed, mappings)
            if compute and isinstance(compute, dict) and transformed is not None:
                transformed = _compute_rows(transformed, compute, variables if isinstance(variables, dict) else {})
            if config.get("distinct"):
                transformed = _distinct(transformed)

            dev_log_transform(
                engine=config.get("engine", "jmespath"),
                expression=expression,
                input_data=raw_input,
                output_data=transformed,
            )

            return Result(ok=True, data=transformed)
        except Exception as exc:
            return Result(
                ok=False,
                error=None,
                meta={"error": f"Transform evaluation error: {exc}"},
            )
