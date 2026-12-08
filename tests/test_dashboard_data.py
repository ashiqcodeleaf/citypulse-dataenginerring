"""Integration tests for Stage 3 dashboard Gold warehouse read layer."""
import pytest

from dashboard.data import (
    DB_PATH,
    load_cities,
    load_daily_summary,
    load_hourly_facts,
    load_warehouse_stats,
)


@pytest.mark.skipif(not DB_PATH.exists(), reason="DuckDB Gold warehouse not built yet")
def test_dashboard_gold_loaders_return_expected_schemas():
    cities = load_cities()
    hourly = load_hourly_facts()
    daily = load_daily_summary()
    stats = load_warehouse_stats()

    assert len(cities) == 5
    assert {"city_id", "city_name", "region", "latitude", "longitude"}.issubset(cities.columns)

    assert not hourly.empty
    assert {
        "observation_id",
        "city_name",
        "us_aqi",
        "aqi_category",
        "rolling_24h_avg_aqi",
        "aqi_z_score",
        "is_aqi_anomaly",
    }.issubset(hourly.columns)

    assert not daily.empty
    assert {"city_id", "observed_date", "avg_aqi", "daily_aqi_rank"}.issubset(daily.columns)

    assert len(stats) == 4
    assert (stats["row_count"] > 0).all()
