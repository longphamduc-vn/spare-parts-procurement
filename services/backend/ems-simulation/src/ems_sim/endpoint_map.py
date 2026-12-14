"""The real EMS paths, for the tools that import captures of the real EMS (trace_import).

The simulator itself serves neutral paths: ``/ems/<api id as folders>.do``. A browser capture of the
real EMS holds the real paths; the endpoint map (``EMS_ENDPOINTS_FILE``, the local file ems-auth
reads, never committed) turns them back into API ids. Without the file only neutral paths are known.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

import yaml

ENV = "EMS_ENDPOINTS_FILE"


def neutral_path(api_id: str) -> str:
    """The simulator's path of an API id."""
    return f"/ems/{api_id.replace('.', '/')}.do"


@dataclass(frozen=True)
class RealPaths:
    by_path: dict[str, str] = field(default_factory=dict)  # real path -> API id
    skip: frozenset[str] = frozenset()  # the EMS app's own start-up calls
    suffix: str = ".do"  # suffix of a Nexacro service call

    def api_id(self, path: str) -> str | None:
        return self.by_path.get(path)


def load_real_paths() -> RealPaths:
    """The map's EMS services (real path -> id), start-up calls and call suffix; empty without a file."""
    file = (os.getenv(ENV) or "").strip()
    if not file:
        return RealPaths()
    ems = (yaml.safe_load(Path(file).read_text(encoding="utf-8")) or {}).get("ems") or {}
    services = {str(path): str(api_id) for api_id, path in (ems.get("services") or {}).items()}
    suffixes = {Path(p).suffix for p in services}
    return RealPaths(
        by_path=services,
        skip=frozenset(str(p) for p in ems.get("trace_skip") or ()),
        suffix=suffixes.pop() if len(suffixes) == 1 else ".do",
    )
