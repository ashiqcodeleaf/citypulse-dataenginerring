"""Integration tests for FastAPI Gold warehouse endpoints."""
from fastapi.testclient import TestClient

from api.main import app
from api.warehouse import DB_PATH

client = TestClient(app)


def test_health_endpoint():
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "warehouse": "duckdb-gold"}


def test_warehouse_endpoints_when_duckdb_exists():
    if not DB_PATH.exists():
        return

    meta = client.get("/api/metadata")
    assert meta.status_code == 200
    meta_json = meta.json()
    assert len(meta_json["cities"]) == 5
    assert meta_json["total_observations"] > 0

    hourly = client.get("/api/hourly", params={"cities": ["Delhi"]})
    assert hourly.status_code == 200
    hourly_rows = hourly.json()
    assert len(hourly_rows) > 0
    assert all(r["city_name"] == "Delhi" for r in hourly_rows)

    daily = client.get("/api/daily")
    assert daily.status_code == 200
    assert len(daily.json()) > 0

    stats = client.get("/api/warehouse")
    assert stats.status_code == 200
    assert len(stats.json()) == 4

    export_ok = client.get("/api/export/mart_city_daily_summary")
    assert export_ok.status_code == 200
    assert "text/csv" in export_ok.headers["content-type"]

    export_bad = client.get("/api/export/not_a_table")
    assert export_bad.status_code == 404
