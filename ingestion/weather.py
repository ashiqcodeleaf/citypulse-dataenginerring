"""Bronze ingestion: hourly weather + air quality from free Open-Meteo APIs."""
import argparse
import datetime as dt
import logging
import pathlib
import sys

import pandas as pd
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(message)s",
)
logger = logging.getLogger("citypulse.ingestion")

CITIES = {
    "delhi": (28.61, 77.21),
    "mumbai": (19.08, 72.88),
    "bengaluru": (12.97, 77.59),
    "chennai": (13.08, 80.27),
    "kolkata": (22.57, 88.36),
}

WEATHER_URL = "https://api.open-meteo.com/v1/forecast"
AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"

WEATHER_COLS = ["time", "temperature_2m", "relative_humidity_2m", "wind_speed_10m"]
AIR_QUALITY_COLS = ["time", "pm2_5", "pm10", "us_aqi"]
EXPECTED_COLS = WEATHER_COLS + [c for c in AIR_QUALITY_COLS if c != "time"]

OUT_DIR = pathlib.Path(__file__).resolve().parents[1] / "data" / "bronze"


def build_session() -> requests.Session:
    """Create an HTTP session configured with exponential-backoff retries."""
    retry = Retry(
        total=3,
        backoff_factor=1,
        status_forcelist=[429, 500, 502, 503, 504],
        allowed_methods=["GET"],
    )
    adapter = HTTPAdapter(max_retries=retry)
    session = requests.Session()
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session


def fetch_hourly(
    session: requests.Session, url: str, params: dict, expected_cols: list[str]
) -> pd.DataFrame:
    """Fetch hourly payload from Open-Meteo and validate required columns."""
    resp = session.get(url, params=params, timeout=30)
    resp.raise_for_status()
    payload = resp.json()
    if "hourly" not in payload:
        raise ValueError(f"Missing 'hourly' key in response from {url}")
    df = pd.DataFrame(payload["hourly"])
    missing = set(expected_cols) - set(df.columns)
    if missing:
        raise ValueError(f"Missing expected columns {sorted(missing)} from {url}")
    if df.empty:
        raise ValueError(f"Received empty dataframe from {url}")
    return df


def validate_and_prepare(df: pd.DataFrame, now_utc: dt.datetime) -> pd.DataFrame:
    """Validate schema, filter out future forecast hours, and deduplicate on time."""
    missing = set(EXPECTED_COLS) - set(df.columns)
    if missing:
        raise ValueError(f"Merged dataset missing expected columns: {sorted(missing)}")

    df = df.copy()
    df["time"] = pd.to_datetime(df["time"], utc=True, errors="raise")
    df = df[df["time"] <= now_utc]
    df = df.drop_duplicates(subset=["time"]).sort_values("time").reset_index(drop=True)

    if df.empty:
        raise ValueError("No valid historical rows remaining after filtering to <= now_utc")
    return df


def write_hive_partitions(df: pd.DataFrame, city: str, ingested_at: str) -> int:
    """Write idempotent Hive-partitioned Parquet under city=<city>/date=<YYYY-MM-DD>."""
    df = df.copy()
    df["_ingested_at"] = ingested_at
    df["_event_date"] = df["time"].dt.strftime("%Y-%m-%d")

    partitions_written = 0
    for event_date, part_df in df.groupby("_event_date", sort=True):
        part_dir = OUT_DIR / f"city={city}" / f"date={event_date}"
        part_dir.mkdir(parents=True, exist_ok=True)
        # Keep city and date strictly in Hive folder names to avoid duplicate columns in DuckDB.
        out_df = part_df.drop(columns=["_event_date"])
        out_df.to_parquet(part_dir / "data.parquet", index=False)
        partitions_written += 1
    return partitions_written


def run(days: int) -> None:
    """Ingest weather and air quality history for all configured cities."""
    session = build_session()
    now_utc = dt.datetime.now(dt.timezone.utc)
    ingested_at = now_utc.isoformat()
    total_rows = 0

    logger.info("Starting Bronze ingestion for %d cities (past_days=%d)", len(CITIES), days)
    for city, (lat, lon) in CITIES.items():
        common = {
            "latitude": lat,
            "longitude": lon,
            "past_days": days,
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
        prepared = validate_and_prepare(merged, now_utc)
        partitions = write_hive_partitions(prepared, city, ingested_at)
        total_rows += len(prepared)
        logger.info(
            "city=%s | rows=%d | partitions=%d | min_time=%s | max_time=%s",
            city,
            len(prepared),
            partitions,
            prepared["time"].min().isoformat(),
            prepared["time"].max().isoformat(),
        )

    logger.info("Completed Bronze ingestion | total_rows=%d", total_rows)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Ingest Open-Meteo Bronze Parquet partitions.")
    parser.add_argument(
        "--days",
        type=int,
        default=14,
        help="Number of past days to fetch (1 to 90, default: 14).",
    )
    args = parser.parse_args(argv)
    if not 1 <= args.days <= 90:
        parser.error("--days must be between 1 and 90")
    return args


if __name__ == "__main__":
    cli_args = parse_args()
    try:
        run(days=cli_args.days)
    except Exception:
        logger.exception("Bronze ingestion failed")
        sys.exit(1)
