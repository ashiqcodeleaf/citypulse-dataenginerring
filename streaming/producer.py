"""Kafka/Redpanda producer emitting CityPulse hourly sensor events."""
import argparse
import datetime as dt
import logging
import pathlib
import random
import sys
import time

ROOT_DIR = pathlib.Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from ingestion.weather import (  # noqa: E402
    AIR_QUALITY_COLS,
    AIR_QUALITY_URL,
    CITIES,
    WEATHER_COLS,
    WEATHER_URL,
    build_session,
    fetch_hourly,
)
from streaming.schema import SensorEvent  # noqa: E402

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(message)s",
)
logger = logging.getLogger("citypulse.streaming.producer")


def build_simulated_event(city_id: str, now_utc: dt.datetime | None = None) -> SensorEvent:
    """Create a realistic synthetic sensor event for offline testing."""
    ts = (now_utc or dt.datetime.now(dt.timezone.utc)).replace(microsecond=0).isoformat()
    base_aqi = {
        "delhi": 210,
        "kolkata": 180,
        "mumbai": 160,
        "chennai": 75,
        "bengaluru": 65,
    }.get(city_id, 100)
    aqi = max(10, min(500, base_aqi + random.randint(-20, 25)))
    pm25 = round(aqi * 0.62 + random.uniform(-4.0, 6.0), 1)
    pm10 = round(pm25 * 1.15 + random.uniform(1.0, 8.0), 1)
    return SensorEvent(
        city_id=city_id,
        observed_at_utc=ts,
        temperature_c=round(random.uniform(16.0, 33.0), 1),
        relative_humidity_pct=random.randint(35, 88),
        wind_speed_kmh=round(random.uniform(2.0, 18.0), 1),
        pm2_5_ugm3=max(0.0, pm25),
        pm10_ugm3=max(0.0, pm10),
        us_aqi=aqi,
        source="simulated-stream",
    )


def fetch_latest_city_event(city_id: str, lat: float, lon: float) -> SensorEvent:
    """Fetch the latest observed hour from Open-Meteo and validate as SensorEvent."""
    session = build_session()
    common = {
        "latitude": lat,
        "longitude": lon,
        "past_days": 1,
        "forecast_days": 1,
        "timezone": "UTC",
    }
    weather_df = fetch_hourly(
        session,
        WEATHER_URL,
        {**common, "hourly": "temperature_2m,relative_humidity_2m,wind_speed_10m"},
        WEATHER_COLS,
    )
    aqi_df = fetch_hourly(
        session,
        AIR_QUALITY_URL,
        {**common, "hourly": "pm2_5,pm10,us_aqi"},
        AIR_QUALITY_COLS,
    )
    merged = weather_df.merge(aqi_df, on="time", how="inner")
    merged["time_dt"] = merged["time"].astype(str)
    now_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M")
    past = merged[merged["time_dt"] <= now_iso]
    latest = (past if not past.empty else merged).iloc[-1]

    return SensorEvent(
        city_id=city_id,
        observed_at_utc=f"{latest['time']}:00+00:00"
        if len(str(latest["time"])) == 16
        else str(latest["time"]),
        temperature_c=float(latest["temperature_2m"]),
        relative_humidity_pct=int(latest["relative_humidity_2m"]),
        wind_speed_kmh=float(latest["wind_speed_10m"]),
        pm2_5_ugm3=float(latest["pm2_5"]),
        pm10_ugm3=float(latest["pm10"]),
        us_aqi=int(latest["us_aqi"]),
        source="open-meteo-stream",
    )


def publish_events(
    bootstrap_servers: str,
    topic: str,
    count: int,
    interval: float,
    simulate: bool,
    dry_run: bool,
) -> int:
    """Publish `count` cycles of 5-city events to Kafka/Redpanda or dry-run stdout."""
    producer = None
    if not dry_run:
        from kafka import KafkaProducer

        producer = KafkaProducer(
            bootstrap_servers=bootstrap_servers,
            key_serializer=lambda k: k.encode("utf-8"),
            value_serializer=lambda v: v.encode("utf-8"),
            acks="all",
        )

    sent = 0
    try:
        for cycle in range(count):
            for city_id, (lat, lon) in CITIES.items():
                event = (
                    build_simulated_event(city_id)
                    if simulate
                    else fetch_latest_city_event(city_id, lat, lon)
                )
                payload = event.model_dump_json()
                if dry_run:
                    logger.info("[DRY-RUN] topic=%s key=%s payload=%s", topic, city_id, payload)
                else:
                    assert producer is not None
                    producer.send(topic, key=city_id, value=payload)
                    logger.info(
                        "Published topic=%s key=%s aqi=%d ts=%s",
                        topic,
                        city_id,
                        event.us_aqi,
                        event.observed_at_utc,
                    )
                sent += 1
            if producer is not None:
                producer.flush()
            if cycle + 1 < count and interval > 0:
                time.sleep(interval)
    finally:
        if producer is not None:
            producer.close()
    return sent


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="CityPulse Kafka/Redpanda event producer.")
    parser.add_argument("--bootstrap-servers", default="localhost:19092")
    parser.add_argument("--topic", default="citypulse.air_quality.raw")
    parser.add_argument("--count", type=int, default=1, help="Number of 5-city publish cycles.")
    parser.add_argument("--interval", type=float, default=5.0, help="Seconds between cycles.")
    parser.add_argument("--simulate", action="store_true", help="Emit synthetic sensor readings.")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate and print events without connecting to a Kafka broker.",
    )
    return parser.parse_args(argv)


if __name__ == "__main__":
    args = parse_args()
    total = publish_events(
        bootstrap_servers=args.bootstrap_servers,
        topic=args.topic,
        count=args.count,
        interval=args.interval,
        simulate=args.simulate,
        dry_run=args.dry_run,
    )
    logger.info("Producer finished | events_processed=%d", total)
