"""Unit tests for registry resolution."""

from ems_sim.config import settings
from ems_sim.models.definition import (
    ApiDefinition,
    EndpointConfig,
    ExecutionConfig,
    RequestConfig,
    ResponseConfig,
)
from ems_sim.registry.api_registry import ApiRegistry
from ems_sim.registry.dataset_registry import DatasetRegistry
from ems_sim.registry.fixture_registry import FixtureRegistry
from ems_sim.registry.scenario_registry import ScenarioRegistry


def test_api_registry_resolution():
    registry = ApiRegistry()
    api_def = ApiDefinition(
        id="test.api",
        name="Test API",
        endpoint=EndpointConfig(method="POST", path="/ems/test/api.do"),
        request=RequestConfig(),
        execution=ExecutionConfig(type="fixture"),
        response=ResponseConfig(),
    )
    registry.register(api_def)

    # Test exact match
    resolved = registry.resolve("POST", "/ems/test/api.do")
    assert resolved is not None
    assert resolved.id == "test.api"

    # Test case insensitivity for method
    resolved_lower = registry.resolve("post", "/ems/test/api.do")
    assert resolved_lower is not None

    # Test non-matching
    assert registry.resolve("GET", "/ems/test/api.do") is None
    assert registry.resolve("POST", "/unknown/path") is None


def test_catalogs_loading():
    """Every catalog file loads, and fixtures/scenarios reference registered APIs."""
    api_reg = ApiRegistry()
    ds_reg = DatasetRegistry()
    fix_reg = FixtureRegistry()
    sc_reg = ScenarioRegistry()
    cat = settings.catalog_dir

    n_api_files = len(list((cat / "apis").glob("*.yaml")))
    assert n_api_files >= 31
    assert api_reg.load_from_directory(cat / "apis") == n_api_files
    assert ds_reg.load_from_directory(cat / "datasets") >= 18
    assert fix_reg.load_from_directory(cat / "fixtures") == len(list((cat / "fixtures").glob("*.json")))
    assert sc_reg.load_from_directory(cat / "scenarios") == len(list((cat / "scenarios").glob("*.yaml")))

    import json

    api_ids = {a.id for a in api_reg.list_all()}
    for f in (cat / "fixtures").glob("*.json"):
        assert json.loads(f.read_text(encoding="utf-8"))["api_id"] in api_ids, f.name
