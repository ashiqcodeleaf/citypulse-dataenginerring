"""Unit tests for Stage 6 Kafka/Redpanda schemas, micro-batching, and DLQ routing."""
import json

import duckdb
import pytest
from pydantic import ValidationError

from streaming.consumer import process_raw_messages
from streaming.schema import SensorEvent


def test_sensor_event_contract_accepts_valid_and_rejects_out_of_bounds():
    valid = SensorEvent(
        city_id="  Mumbai ",
        observed_at_utc="2026-12-08T10:00:00+00:00",
        temperature_c=29.4,
        relative_humidity_pct=65,
        wind_speed_kmh=11.2,
        pm2_5_ugm3=42.5,
        pm10_ugm3=58.0,
        us_aqi=118,
    )
    assert valid.city_id == "mumbai"

    with pytest.raises(ValidationError):
        SensorEvent(
            city_id="delhi",
            observed_at_utc="2026-12-08T10:00:00+00:00",
            temperature_c=20.0,
            relative_humidity_pct=120,
            wind_speed_kmh=5.0,
            pm2_5_ugm3=-3.0,
            pm10_ugm3=10.0,
            us_aqi=1500,
        )


def test_process_raw_messages_splits_valid_parquet_and_dead_letter(tmp_path):
    out_dir = tmp_path / "bronze_stream"
    dlq_path = tmp_path / "dead_letter" / "invalid_events.jsonl"

    good_msg = SensorEvent(
        city_id="bengaluru",
        observed_at_utc="2026-12-08T11:00:00+00:00",
        temperature_c=22.1,
        relative_humidity_pct=70,
        wind_speed_kmh=9.4,
        pm2_5_ugm3=18.2,
        pm10_ugm3=25.0,
        us_aqi=64,
    ).model_dump_json()

    bad_json = "{not-valid-json"
    bad_bounds = json.dumps(
        {
            "city_id": "chennai",
            "observed_at_utc": "2026-12-08T11:00:00+00:00",
            "temperature_c": 30.0,
            "relative_humidity_pct": 80,
            "wind_speed_kmh": 12.0,
            "pm2_5_ugm3": 15.0,
            "pm10_ugm3": 20.0,
            "us_aqi": 1500,
        }
    )

    stats = process_raw_messages(
        [good_msg, bad_json, bad_bounds],
        out_dir=out_dir,
        dead_letter_path=dlq_path,
    )

    assert stats == {"valid": 1, "invalid": 2, "files_written": 1}
    assert dlq_path.exists()
    dlq_lines = dlq_path.read_text(encoding="utf-8").strip().splitlines()
    assert len(dlq_lines) == 2

    glob_path = (out_dir / "city=*" / "date=*" / "batch_*.parquet").as_posix()
    with duckdb.connect() as con:
        rows = con.execute(
            "select city, us_aqi from read_parquet(?, hive_partitioning=true)", [glob_path]
        ).fetchall()
    assert rows == [("bengaluru", 64)]
