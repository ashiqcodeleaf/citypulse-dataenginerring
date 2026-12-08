"""Unit tests for Stage 1 Bronze ingestion validation and Hive partitioning."""
import datetime as dt

import duckdb
import pandas as pd
import pytest

from ingestion import weather


def test_validate_and_prepare_filters_future_and_deduplicates():
    now_utc = dt.datetime(2026, 12, 8, 12, 0, tzinfo=dt.timezone.utc)
    raw = pd.DataFrame(
        {
            "time": [
                "2026-12-08T10:00",
                "2026-12-08T10:00",  # duplicate timestamp
                "2026-12-08T11:00",
                "2026-12-08T15:00",  # future forecast hour
            ],
            "temperature_2m": [20.0, 20.5, 21.0, 23.0],
            "relative_humidity_2m": [70, 70, 68, 60],
            "wind_speed_10m": [8.5, 8.5, 9.0, 10.0],
            "pm2_5": [45.0, 45.0, 48.0, 50.0],
            "pm10": [60.0, 60.0, 62.0, 64.0],
            "us_aqi": [110, 110, 115, 120],
        }
    )

    cleaned = weather.validate_and_prepare(raw, now_utc)
    assert len(cleaned) == 2
    assert cleaned["time"].max() <= now_utc


def test_validate_and_prepare_rejects_missing_columns():
    now_utc = dt.datetime(2026, 12, 8, 12, 0, tzinfo=dt.timezone.utc)
    incomplete = pd.DataFrame({"time": ["2026-12-08T10:00"], "temperature_2m": [22.0]})

    with pytest.raises(ValueError, match="missing expected columns"):
        weather.validate_and_prepare(incomplete, now_utc)


def test_write_hive_partitions_is_idempotent_and_duckdb_readable(tmp_path, monkeypatch):
    monkeypatch.setattr(weather, "OUT_DIR", tmp_path)
    df = pd.DataFrame(
        {
            "time": pd.to_datetime(
                ["2026-12-07T23:00:00Z", "2026-12-08T00:00:00Z"], utc=True
            ),
            "temperature_2m": [18.5, 19.2],
            "relative_humidity_2m": [75, 72],
            "wind_speed_10m": [6.4, 7.1],
            "pm2_5": [55.0, 52.0],
            "pm10": [70.0, 68.0],
            "us_aqi": [140, 132],
        }
    )

    written_first = weather.write_hive_partitions(df, "delhi", "2026-12-08T01:00:00+00:00")
    written_second = weather.write_hive_partitions(df, "delhi", "2026-12-08T02:00:00+00:00")

    assert written_first == 2
    assert written_second == 2
    assert (tmp_path / "city=delhi" / "date=2026-12-07" / "data.parquet").exists()
    assert (tmp_path / "city=delhi" / "date=2026-12-08" / "data.parquet").exists()

    glob_path = (tmp_path / "city=*" / "date=*" / "data.parquet").as_posix()
    with duckdb.connect() as con:
        total = con.execute(
            "select count(*) from read_parquet(?, hive_partitioning=true)", [glob_path]
        ).fetchone()[0]
        cities = con.execute(
            "select distinct city from read_parquet(?, hive_partitioning=true)", [glob_path]
        ).fetchall()

    assert total == 2
    assert cities == [("delhi",)]
