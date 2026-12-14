from pathlib import Path

from ems_sim.config import settings
from ems_sim.endpoint_map import load_real_paths, neutral_path
from ems_sim.sample_capture import load_apis


def test_every_api_is_served_at_the_neutral_path_of_its_id() -> None:
    # ems-auth calls a logical name at /ems/<id as folders>.do unless the endpoint map says otherwise.
    for api in load_apis(settings.catalog_dir).values():
        assert api.path == neutral_path(api.id), api.id


def test_the_map_file_turns_real_paths_back_into_ids(tmp_path: Path, monkeypatch) -> None:
    file = tmp_path / "map.yaml"
    file.write_text("ems:\n  services:\n    a.b.c: /x/y/c.real\n  trace_skip: [/x/start.real]\n", encoding="utf-8")
    monkeypatch.setenv("EMS_ENDPOINTS_FILE", str(file))
    real = load_real_paths()
    assert real.api_id("/x/y/c.real") == "a.b.c"
    assert real.skip == frozenset({"/x/start.real"})
    assert real.suffix == ".real"
    monkeypatch.delenv("EMS_ENDPOINTS_FILE")
    assert load_real_paths().api_id("/x/y/c.real") is None
