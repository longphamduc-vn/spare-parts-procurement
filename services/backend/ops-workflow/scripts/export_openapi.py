"""Regenerate openapi/openapi.yaml from the FastAPI application.

Usage (from services/backend/ops-workflow):  python scripts/export_openapi.py
"""

from pathlib import Path

import yaml

from opsflow.api.main import create_app

TARGET = Path(__file__).resolve().parent.parent / "openapi" / "openapi.yaml"


def main() -> None:
    spec = create_app().openapi()
    TARGET.write_text(yaml.safe_dump(spec, sort_keys=False, allow_unicode=True), encoding="utf-8")
    print(f"Wrote {TARGET} ({len(spec.get('paths', {}))} paths)")


if __name__ == "__main__":
    main()
