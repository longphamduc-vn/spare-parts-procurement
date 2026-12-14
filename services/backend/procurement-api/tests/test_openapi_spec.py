import importlib.util
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parent.parent


def test_committed_openapi_spec_is_current() -> None:
    spec = importlib.util.spec_from_file_location(
        "export_openapi", SERVICE_DIR / "scripts" / "export_openapi.py"
    )
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    committed = (SERVICE_DIR / "openapi" / "openapi.yaml").read_text(encoding="utf-8")
    assert committed == module.render(), (
        "openapi/openapi.yaml is out of date: run `python scripts/export_openapi.py`"
    )
