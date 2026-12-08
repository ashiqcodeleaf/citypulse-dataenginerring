"""Read-only DuckDB Gold warehouse query layer for the CityPulse REST API."""
import datetime as dt
import math
import pathlib
from typing import Any

import duckdb
import pandas as pd

DB_PATH = pathlib.Path(__file__).resolve().parents[1] / "data" / "citypulse.duckdb"

EXPORTABLE_TABLES = {
    "mart_city_daily_summary": "gold.mart_city_daily_summary",
    "fct_hourly_air_quality": "gold.fct_hourly_air_quality",
}


def _query(sql: str, params: list[Any] | None = None) -> pd.DataFrame:
    """Execute a parameterized SQL query against the Gold DuckDB warehouse in read-only mode."""
    if not DB_PATH.exists():
        raise FileNotFoundError(
            f"DuckDB warehouse not found at {DB_PATH}. Run dbt build first."
        )
    with duckdb.connect(str(DB_PATH), read_only=True) as con:
        return con.execute(sql, params or []).df()


def _to_json_value(value: Any) -> Any:
    """Convert pandas/numpy/datetime values into JSON-safe Python primitives."""
    if value is None:
        return None
    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
        return None
    if pd.isna(value):
        return None
    if isinstance(value, pd.Timestamp):
        return value.isoformat()
    if isinstance(value, (dt.datetime, dt.date)):
        return value.isoformat()
    if hasattr(value, "item"):
        return value.item()
    return value


def _df_to_records(df: pd.DataFrame) -> list[dict[str, Any]]:
    """Convert a DataFrame to JSON-safe list of dicts with no NaN or Timestamp objects."""
    raw_records = df.to_dict(orient="records")
    return [
        {str(key): _to_json_value(val) for key, val in row.items()}
        for row in raw_records
    ]


def _build_filters(
    cities: list[str] | None,
    start_date: str | None,
    end_date: str | None,
    date_col: str,
) -> tuple[str, list[Any]]:
    """Build parameterized SQL WHERE clause for optional city and date bounds."""
    clauses: list[str] = []
    params: list[Any] = []

    if cities:
        clean_cities = [c.strip().lower() for c in cities if c.strip()]
        if clean_cities:
            placeholders = ", ".join("?" for _ in clean_cities)
            clauses.append(
                f"(lower(c.city_name) in ({placeholders}) or lower(c.city_id) in ({placeholders}))"
            )
            params.extend(clean_cities)
            params.extend(clean_cities)

    if start_date:
        clauses.append(f"{date_col} >= cast(? as date)")
        params.append(start_date)

    if end_date:
        clauses.append(f"{date_col} <= cast(? as date)")
        params.append(end_date)

    where_sql = f"where {' and '.join(clauses)}" if clauses else ""
    return where_sql, params


def get_metadata() -> dict[str, Any]:
    """Return cities catalog and overall Gold observation bounds."""
    cities_df = _query(
        """
        select
            city_id,
            city_name,
            state,
            region,
            latitude,
            longitude,
            population_millions,
            climate_zone
        from gold.dim_city
        order by city_name
        """
    )
    bounds_df = _query(
        """
        select
            strftime(min(observed_date), '%Y-%m-%d') as min_date,
            strftime(max(observed_date), '%Y-%m-%d') as max_date,
            max(ingested_at_utc) as last_ingested_utc,
            count(*) as total_observations
        from gold.fct_hourly_air_quality
        """
    )
    bounds = _df_to_records(bounds_df)[0]
    return {
        "cities": _df_to_records(cities_df),
        "min_date": bounds["min_date"],
        "max_date": bounds["max_date"],
        "last_ingested_utc": bounds["last_ingested_utc"],
        "total_observations": bounds["total_observations"],
    }


def get_hourly(
    cities: list[str] | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
) -> list[dict[str, Any]]:
    """Return hourly facts joined with city and date dimensions."""
    where_sql, params = _build_filters(cities, start_date, end_date, "f.observed_date")
    df = _query(
        f"""
        select
            f.observation_id,
            f.city_id,
            c.city_name,
            c.state,
            c.region,
            c.latitude,
            c.longitude,
            c.population_millions,
            c.climate_zone,
            strftime(f.observed_date, '%Y-%m-%d') as observed_date,
            d.day_name,
            d.is_weekend,
            f.observed_at_utc,
            f.observed_hour_utc,
            f.temperature_c,
            f.relative_humidity_pct,
            f.wind_speed_kmh,
            f.pm2_5_ugm3,
            f.pm10_ugm3,
            f.us_aqi,
            f.aqi_category,
            f.rolling_24h_avg_aqi,
            f.rolling_7d_avg_aqi,
            f.aqi_hourly_delta,
            f.aqi_z_score,
            f.is_aqi_anomaly,
            f.ingested_at_utc
        from gold.fct_hourly_air_quality as f
        inner join gold.dim_city as c
            on f.city_id = c.city_id
        inner join gold.dim_date as d
            on f.observed_date = d.date_key
        {where_sql}
        order by f.observed_at_utc, c.city_name
        """,
        params,
    )
    return _df_to_records(df)


def get_daily(
    cities: list[str] | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
) -> list[dict[str, Any]]:
    """Return daily city summary mart joined with city attributes."""
    where_sql, params = _build_filters(cities, start_date, end_date, "m.observed_date")
    df = _query(
        f"""
        select
            m.city_id,
            m.city_name,
            m.region,
            c.latitude,
            c.longitude,
            c.population_millions,
            c.climate_zone,
            strftime(m.observed_date, '%Y-%m-%d') as observed_date,
            m.hours_observed,
            m.avg_aqi,
            m.max_aqi,
            m.min_aqi,
            m.avg_pm2_5,
            m.max_pm2_5,
            m.avg_pm10,
            m.avg_temp_c,
            m.avg_humidity_pct,
            m.avg_wind_speed_kmh,
            m.unhealthy_hours,
            m.anomaly_hours,
            m.daily_aqi_rank
        from gold.mart_city_daily_summary as m
        inner join gold.dim_city as c
            on m.city_id = c.city_id
        {where_sql}
        order by m.observed_date, m.daily_aqi_rank
        """,
        params,
    )
    return _df_to_records(df)


def get_warehouse_stats() -> list[dict[str, Any]]:
    """Return row counts, grain, date bounds, and freshness across Gold tables."""
    df = _query(
        """
        select
            'gold.dim_city' as table_name,
            'Dimension' as table_type,
            '1 row per monitored city' as grain,
            count(*) as row_count,
            null::timestamp as min_observed_utc,
            null::timestamp as max_observed_utc,
            null::timestamptz as max_ingested_at
        from gold.dim_city
        union all
        select
            'gold.dim_date' as table_name,
            'Dimension' as table_type,
            '1 row per calendar date' as grain,
            count(*) as row_count,
            min(date_key)::timestamp as min_observed_utc,
            max(date_key)::timestamp as max_observed_utc,
            null::timestamptz as max_ingested_at
        from gold.dim_date
        union all
        select
            'gold.fct_hourly_air_quality' as table_name,
            'Fact' as table_type,
            '1 row per city per hour (UTC)' as grain,
            count(*) as row_count,
            min(observed_at_utc) as min_observed_utc,
            max(observed_at_utc) as max_observed_utc,
            max(ingested_at_utc) as max_ingested_at
        from gold.fct_hourly_air_quality
        union all
        select
            'gold.mart_city_daily_summary' as table_name,
            'Mart' as table_type,
            '1 row per city per day' as grain,
            count(*) as row_count,
            min(observed_date)::timestamp as min_observed_utc,
            max(observed_date)::timestamp as max_observed_utc,
            null::timestamptz as max_ingested_at
        from gold.mart_city_daily_summary
        """
    )
    return _df_to_records(df)


def export_table_csv(table_name: str) -> str:
    """Export an allowlisted Gold table to a CSV string."""
    qualified = EXPORTABLE_TABLES.get(table_name)
    if qualified is None:
        raise KeyError(f"Unknown or non-exportable table: {table_name}")
    df = _query(f"select * from {qualified}")
    return df.to_csv(index=False)
