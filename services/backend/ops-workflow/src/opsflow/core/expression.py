"""Safe expression interpolation and sandboxed condition evaluation.

Complies with section 7 of AGENTS.md: No eval, sandboxed functions, strict namespace scoping.
"""

import re
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from simpleeval import SimpleEval  # type: ignore[import-untyped]

from opsflow.core.errors import ExpressionError
from opsflow.secrets.provider import get_secret_provider

EXPR_PATTERN = re.compile(r"\$\{([a-zA-Z0-9_.\[\]]+)\}")
PREDICATE_PATTERN = re.compile(r"any\((.+?),\s*([a-zA-Z0-9_]+)\s*==\s*['\"](.+?)['\"]\)")


def _safe_any(iterable: Any, key_fn: Any = None) -> bool:
    if not iterable:
        return False
    return any(iterable) if key_fn is None else any(key_fn(x) for x in iterable)


def _safe_all(iterable: Any, key_fn: Any = None) -> bool:
    if not iterable:
        return True
    return all(iterable) if key_fn is None else all(key_fn(x) for x in iterable)


def _safe_contains(collection: Any, item: Any) -> bool:
    return collection is not None and item in collection


#: The only functions a condition may call.
SAFE_FUNCTIONS: dict[str, Any] = {"any": _safe_any, "all": _safe_all, "len": len, "contains": _safe_contains}


def _resolve_dotted_path(root: Any, path: Sequence[str]) -> Any:
    """Safely traverse a nested dictionary or object hierarchy by path segments."""
    curr = root
    for segment in path:
        if curr is None:
            return None
        if isinstance(curr, dict):
            curr = curr.get(segment)
        elif isinstance(curr, (list, tuple)):
            try:
                idx = int(segment)
                curr = curr[idx]
            except (ValueError, IndexError):
                return None
        elif hasattr(curr, segment):
            curr = getattr(curr, segment)
        else:
            return None
    return curr


class ExpressionEvaluator:
    """Evaluates expressions and interpolations against a workflow execution context."""

    def __init__(
        self,
        inputs: dict[str, Any] | None = None,
        env: dict[str, str] | None = None,
        step_outputs: dict[str, Any] | None = None,
        item: Any = None,
        run_id: str = "run_default",
        started_at: str | None = None,
    ) -> None:
        self.inputs = inputs or {}
        self.env = env or {}
        self.step_outputs = step_outputs or {}
        self.item = item
        self.run_id = run_id
        self.started_at = started_at or datetime.now(UTC).isoformat()
        self.secret_provider = get_secret_provider()

    def _resolve_variable(self, expr: str) -> Any:
        """Resolve a variable from allowed namespaces: inputs, env, secrets, steps, item, run."""
        normalized_expr = expr.replace("[", ".").replace("]", "")
        parts = [p for p in normalized_expr.split(".") if p]
        if not parts:
            return None
        resolver = {
            "inputs": self._resolve_inputs,
            "env": self._resolve_env,
            "secrets": self._resolve_secret,
            "steps": self._resolve_steps,
            "item": self._resolve_item,
            "run": self._resolve_run,
        }.get(parts[0])
        if resolver is None:
            raise ExpressionError(
                f"Unauthorized or unknown expression namespace '{parts[0]}'. "
                "Allowed: inputs, env, secrets, steps, item, run."
            )
        return resolver(parts[1:])

    def _resolve_inputs(self, rest: list[str]) -> Any:
        return _resolve_dotted_path(self.inputs, rest) if rest else self.inputs

    def _resolve_env(self, rest: list[str]) -> Any:
        return self.env.get(rest[0]) if rest else self.env

    def _resolve_secret(self, rest: list[str]) -> Any:
        if not rest:
            raise ExpressionError("Secret expression requires key name: '${secrets.KEY}'")
        return self.secret_provider.get_secret(rest[0])

    def _resolve_steps(self, rest: list[str]) -> Any:
        """``steps.<id>``, ``steps.<id>.outputs...`` (wrapped or not) or ``steps.<id>.<path>``."""
        if not rest:
            return self.step_outputs
        step_data = self.step_outputs.get(rest[0], {})
        if len(rest) == 1:
            return step_data
        if rest[1] != "outputs":
            return _resolve_dotted_path(step_data, rest[1:])
        wrapped = isinstance(step_data, dict) and "outputs" in step_data
        target = step_data["outputs"] if wrapped else step_data
        return _resolve_dotted_path(target, rest[2:]) if len(rest) > 2 else target

    def _resolve_item(self, rest: list[str]) -> Any:
        return _resolve_dotted_path(self.item, rest) if rest else self.item

    def _resolve_run(self, rest: list[str]) -> Any:
        if rest and rest[0] == "id":
            return self.run_id
        if rest and rest[0] == "started_at":
            return self.started_at
        return {"id": self.run_id, "started_at": self.started_at}

    def interpolate(self, val: Any) -> Any:
        """Recursively interpolate ${...} expressions in strings, dictionaries, or lists."""
        if isinstance(val, str):
            # Check if entire string is exactly a single ${...} expression
            stripped = val.strip()
            match = EXPR_PATTERN.fullmatch(stripped)
            if match:
                var_name = match.group(1)
                return self._resolve_variable(var_name)

            # Otherwise, perform string substitution
            def repl(m: re.Match[str]) -> str:
                res = self._resolve_variable(m.group(1))
                return "" if res is None else str(res)

            return EXPR_PATTERN.sub(repl, val)

        elif isinstance(val, dict):
            return {k: self.interpolate(v) for k, v in val.items()}
        elif isinstance(val, list):
            return [self.interpolate(v) for v in val]
        return val

    def evaluate_condition(self, condition: str) -> bool:
        """Evaluate a boolean condition string safely without eval()."""
        if not condition or not condition.strip():
            return True

        # Predicate form: any(steps.normalize.outputs, status == 'fault')
        predicate_match = PREDICATE_PATTERN.match(condition.strip())
        if predicate_match:
            return self._any_field_equals(*(g.strip() for g in predicate_match.groups()))

        evaluator = SimpleEval()
        evaluator.names = {
            "inputs": self.inputs,
            "env": self.env,
            "steps": {
                sid: data.get("outputs", data) if isinstance(data, dict) else data
                for sid, data in self.step_outputs.items()
            },
            "item": self.item,
            "run": {"id": self.run_id, "started_at": self.started_at},
        }
        evaluator.functions = SAFE_FUNCTIONS
        try:
            return bool(evaluator.eval(condition))
        except Exception as exc:
            raise ExpressionError(f"Condition evaluation failed for '{condition}': {exc}") from exc

    def _any_field_equals(self, collection_expr: str, field_name: str, target_val: str) -> bool:
        collection = self.interpolate(f"${{{collection_expr}}}")
        if not isinstance(collection, list):
            return False
        return any(
            isinstance(elem, dict) and str(elem.get(field_name)) == target_val for elem in collection
        )
