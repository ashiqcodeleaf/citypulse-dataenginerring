"""Read-only DuckDB query layer for the CityPulse analytics dashboard."""
import pathlib

import duckdb
import pandas as pd

DB_PATH = pathlib.Path(__file__).resolve().parents[1] / "data" / "citypulse.duckdb"


def _query(sql: str) -> pd.DataFrame:
    """Execute a SQL query against the Gold DuckDB warehouse in read-only mode."""
    if not DB_PATH.exists():
        raise FileNotFoundError(
            f"DuckDB warehouse not found at {DB_PATH}. Run dbt build first."
        )
    with duckdb.connect(str(DB_PATH), read_only=True) as con:
        return con.execute(sql).df()


def load_cities() -> pd.DataFrame:
    """Load city dimension attributes."""
    return _query(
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


def load_hourly_facts() -> pd.DataFrame:
    """Load hourly air quality and weather facts joined with city and date dimensions."""
    return _query(
        """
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
            f.observed_date,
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
        order by f.observed_at_utc, c.city_name
        """
    )


def load_daily_summary() -> pd.DataFrame:
    """Load daily city summary mart joined with city coordinates and metadata."""
    return _query(
        """
        select
            m.city_id,
            m.city_name,
            m.region,
            c.latitude,
            c.longitude,
            c.population_millions,
            c.climate_zone,
            m.observed_date,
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
        order by m.observed_date, m.daily_aqi_rank
        """
    )


def load_warehouse_stats() -> pd.DataFrame:
    """Load Gold table row counts and freshness metadata."""
    return _query(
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
