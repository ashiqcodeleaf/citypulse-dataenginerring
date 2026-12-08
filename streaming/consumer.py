"""Kafka/Redpanda consumer writing micro-batch Parquet with dead-letter routing."""
import argparse
import datetime as dt
import json
import logging
import pathlib
import sys

import pandas as pd
from pydantic import ValidationError

ROOT_DIR = pathlib.Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from ingestion.weather import CITIES  # noqa: E402
from streaming.producer import build_simulated_event  # noqa: E402
from streaming.schema import SensorEvent  # noqa: E402

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(message)s",
)
logger = logging.getLogger("citypulse.streaming.consumer")

DEFAULT_STREAM_DIR = ROOT_DIR / "data" / "bronze_stream"
DEFAULT_DLQ_PATH = ROOT_DIR / "data" / "dead_letter" / "invalid_events.jsonl"


def flush_micro_batch(events: list[SensorEvent], out_dir: pathlib.Path) -> list[pathlib.Path]:
    """Write validated SensorEvents to Hive-partitioned micro-batch Parquet files."""
    if not events:
        return []

    ingested_at = dt.datetime.now(dt.timezone.utc)
    batch_tag = ingested_at.strftime("%Y%m%dT%H%M%S%fZ")
    records = [e.model_dump() for e in events]
    df = pd.DataFrame(records)
    df["_ingested_at"] = ingested_at.isoformat()
    df["_event_date"] = pd.to_datetime(df["observed_at_utc"], utc=True).dt.strftime("%Y-%m-%d")

    written_paths: list[pathlib.Path] = []
    for (city_id, event_date), part_df in df.groupby(["city_id", "_event_date"], sort=True):
        part_dir = out_dir / f"city={city_id}" / f"date={event_date}"
        part_dir.mkdir(parents=True, exist_ok=True)
        out_file = part_dir / f"batch_{batch_tag}.parquet"
        # Keep city and date strictly in Hive path folders to prevent DuckDB duplicate columns.
        out_df = part_df.drop(columns=["city_id", "_event_date"])
        out_df.to_parquet(out_file, index=False)
        written_paths.append(out_file)
    return written_paths


def append_dead_letter(
    raw_payload: str, error_reason: str, dead_letter_path: pathlib.Path
) -> None:
    """Append malformed or invalid events to the dead-letter JSONL file."""
    dead_letter_path.parent.mkdir(parents=True, exist_ok=True)
    record = {
        "failed_at_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "error": error_reason,
        "raw_payload": raw_payload,
    }
    with dead_letter_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(record) + "\n")


def process_raw_messages(
    raw_messages: list[str],
    out_dir: pathlib.Path = DEFAULT_STREAM_DIR,
    dead_letter_path: pathlib.Path = DEFAULT_DLQ_PATH,
) -> dict[str, int]:
    """Validate raw JSON strings, route invalid payloads to DLQ, and flush valid Parquet."""
    valid_events: list[SensorEvent] = []
    invalid_count = 0

    for raw in raw_messages:
        try:
            event = SensorEvent.model_validate_json(raw)
            valid_events.append(event)
        except (ValidationError, ValueError) as exc:
            invalid_count += 1
            append_dead_letter(raw, str(exc), dead_letter_path)
            logger.warning("Routed invalid event to DLQ (%s): %s", dead_letter_path.name, exc)

    written_files = flush_micro_batch(valid_events, out_dir)
    logger.info(
        "Micro-batch complete | valid=%d | dead_letter=%d | files_written=%d",
        len(valid_events),
        invalid_count,
        len(written_files),
    )
    return {
        "valid": len(valid_events),
        "invalid": invalid_count,
        "files_written": len(written_files),
    }


def run_demo_local(out_dir: pathlib.Path, dead_letter_path: pathlib.Path) -> dict[str, int]:
    """Simulate 5 valid city events plus 1 malformed event without requiring a broker."""
    now_utc = dt.datetime.now(dt.timezone.utc)
    raw_messages = [build_simulated_event(city, now_utc).model_dump_json() for city in CITIES]
    # Intentionally malformed payload (out-of-range AQI and negative PM2.5) to prove DLQ routing.
    bad_payload = json.dumps(
        {
            "city_id": "delhi",
            "observed_at_utc": now_utc.isoformat(),
            "temperature_c": 24.5,
            "relative_humidity_pct": 120,
            "wind_speed_kmh": 5.0,
            "pm2_5_ugm3": -10.0,
            "pm10_ugm3": 30.0,
            "us_aqi": 1500,
        }
    )
    raw_messages.append(bad_payload)
    return process_raw_messages(raw_messages, out_dir=out_dir, dead_letter_path=dead_letter_path)


def consume_kafka(
    bootstrap_servers: str,
    topic: str,
    group_id: str,
    batch_size: int,
    max_messages: int | None,
    out_dir: pathlib.Path,
    dead_letter_path: pathlib.Path,
) -> None:
    """Consume messages from Kafka/Redpanda in micro-batches."""
    from kafka import KafkaConsumer

    consumer = KafkaConsumer(
        topic,
        bootstrap_servers=bootstrap_servers,
        group_id=group_id,
        auto_offset_reset="earliest",
        enable_auto_commit=False,
        value_deserializer=lambda v: v.decode("utf-8", errors="replace"),
        consumer_timeout_ms=10000 if max_messages is not None else -1,
    )

    buffer: list[str] = []
    seen = 0
    try:
        for msg in consumer:
            buffer.append(msg.value)
            seen += 1
            if len(buffer) >= batch_size or (max_messages is not None and seen >= max_messages):
                process_raw_messages(buffer, out_dir=out_dir, dead_letter_path=dead_letter_path)
                consumer.commit()
                buffer.clear()
            if max_messages is not None and seen >= max_messages:
                break
        if buffer:
            process_raw_messages(buffer, out_dir=out_dir, dead_letter_path=dead_letter_path)
            consumer.commit()
    finally:
        consumer.close()


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="CityPulse Kafka/Redpanda micro-batch consumer.")
    parser.add_argument("--bootstrap-servers", default="localhost:19092")
    parser.add_argument("--topic", default="citypulse.air_quality.raw")
    parser.add_argument("--group-id", default="citypulse-bronze-writer")
    parser.add_argument("--batch-size", type=int, default=10)
    parser.add_argument("--max-messages", type=int, default=None)
    parser.add_argument(
        "--demo-local",
        action="store_true",
        help="Run a local micro-batch + DLQ demonstration without connecting to Kafka.",
    )
    return parser.parse_args(argv)


if __name__ == "__main__":
    args = parse_args()
    if args.demo_local:
        run_demo_local(out_dir=DEFAULT_STREAM_DIR, dead_letter_path=DEFAULT_DLQ_PATH)
    else:
        consume_kafka(
            bootstrap_servers=args.bootstrap_servers,
            topic=args.topic,
            group_id=args.group_id,
            batch_size=args.batch_size,
            max_messages=args.max_messages,
            out_dir=DEFAULT_STREAM_DIR,
            dead_letter_path=DEFAULT_DLQ_PATH,
        )
