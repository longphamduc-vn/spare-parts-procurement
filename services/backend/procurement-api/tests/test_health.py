from fastapi.testclient import TestClient

from procurement_api.api.main import create_app
from procurement_api.schema_migrations import head_revision
from procurement_api.settings import Settings


def test_health(client: TestClient) -> None:
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_ready_when_migrated(client: TestClient) -> None:
    res = client.get("/ready")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ready"
    assert body["checks"]["migrations"]["current"] == head_revision()


def test_not_ready_without_migrations(settings: Settings) -> None:
    with TestClient(create_app(settings)) as c:
        res = c.get("/ready")
    assert res.status_code == 503
    assert res.json()["checks"]["migrations"]["current"] is None


def test_swagger_ui_is_served_locally(client: TestClient) -> None:
    res = client.get("/api/v1/docs")
    assert res.status_code == 200
    assert "/static/swagger-ui-bundle.js" in res.text
    assert client.get("/static/swagger-ui.css").status_code == 200
