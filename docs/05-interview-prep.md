# 05 — Data Engineering Interview Playbook

Read this guide before every Data Engineer, Analytics Engineer, or Data Analyst interview. Every answer below maps directly to real files and verified numbers in **CityPulse**.

---

## 1. Your 30-Second Pitch

> *"I built CityPulse, an end-to-end Medallion Lakehouse that tracks hourly weather and US Air Quality Index telemetry across 5 Indian metros. It ingests Open-Meteo APIs into idempotent Hive-partitioned Parquet files, transforms them with dbt Core and DuckDB into a Gold Star Schema with rolling Z-score anomaly detection and 25 automated data quality tests, orchestrates runs via Apache Airflow, includes a Redpanda Kafka micro-batch pipeline with a Dead-Letter Queue, and serves a FastAPI + React/TypeScript analytics dashboard—backed by GitHub Actions CI/CD."*

---

## 2. 60-Second Whiteboard Checklist

If an interviewer hands you a marker, draw left-to-right in 4 boxes:
1. **Sources → Bronze:** Open-Meteo REST APIs → Python (`retries`, `--days` backfill) → Hive-partitioned Parquet (`city=.../date=.../`) + Redpanda stream → Dead-Letter Queue.
2. **Silver (dbt views):** `stg_weather_air_quality` (MD5 `observation_id`, `QUALIFY` dedup) → `int_hourly_aqi_enriched` (24h/7d rolling windows, `Z >= 2.0` anomaly flag).
3. **Gold (DuckDB Star Schema + 25 tests):** `dim_city`, `dim_date`, `fct_hourly_air_quality` (1,785 rows), `mart_city_daily_summary` (75 rows).
4. **Serving & Ops:** FastAPI (`/api/*`, read-only DuckDB) → React + TypeScript UI; Airflow DAG (`0 */6 * * *`) + GitHub Actions (`ruff`, `pytest`, `dbt build`, `vite build`).

---

## 3. Top 15 Interview Questions & Concrete Answers

### Q1. How did you make your ingestion pipeline idempotent?
**Answer:** In `ingestion/weather.py`, each run groups records by `(city, event_date)` and overwrites `data/bronze/city=<city>/date=<YYYY-MM-DD>/data.parquet`. We also strip future forecast hours (`time <= now_utc`) and deduplicate on `time`. Re-running `--days 14` produces the exact same **1,785 rows and 0 duplicates** every time. As defense-in-depth, Silver (`stg_weather_air_quality.sql`) also runs `QUALIFY ROW_NUMBER() OVER (PARTITION BY lower(trim(city)), time ORDER BY _ingested_at DESC) = 1`.

### Q2. Why Hive-style partitioning (`city=.../date=...`) and why Parquet instead of CSV?
**Answer:** CSV stores data row-by-row with no types or compression, forcing full scans. **Parquet** is columnar, strongly typed, and compressed—so analytical queries that only read `us_aqi` and `pm2_5` skip every other column. **Hive partitioning** organizes folders by `city` and `date` so DuckDB/Spark can **prune partitions** without opening irrelevant folders. We drop `city` and `date` from inside the Parquet body so DuckDB `hive_partitioning=true` infers them cleanly without duplicate-column conflicts.

### Q3. Explain your Medallion Architecture (Bronze, Silver, Gold).
**Answer:**
- **Bronze** (`data/bronze/`): Raw, immutable Parquet partitions matching source granularity.
- **Silver** (`silver.*` views + `cities_metadata` seed): Standardized types, UTC normalization, deterministic MD5 surrogate keys, deduplication, and statistical enrichment (`int_hourly_aqi_enriched`).
- **Gold** (`gold.*` tables): Materialized **Star Schema** (`dim_city`, `dim_date`, `fct_hourly_air_quality`, `mart_city_daily_summary`) optimized for BI and API consumers.

### Q4. Why use a Star Schema instead of one giant flat table?
**Answer:** Repeating city attributes (`state`, `region`, `latitude`, `longitude`, `population_millions`, `climate_zone`) and calendar attributes (`day_name`, `is_weekend`) on every hourly fact row wastes storage and causes update anomalies. Separating `fct_hourly_air_quality` from `dim_city` and `dim_date` keeps the grain crisp (`1 row per city per hour`), enforces foreign-key integrity via dbt `relationships` tests, and lets us build pre-aggregated marts (`mart_city_daily_summary`) cleanly.

### Q5. How does your anomaly detection work in SQL?
**Answer:** In `dbt/models/intermediate/int_hourly_aqi_enriched.sql`, we use a SQL window over `PARTITION BY city_id ORDER BY observed_at_utc ROWS BETWEEN 167 PRECEDING AND CURRENT ROW` (7 days = 168 hours) to compute `rolling_7d_avg_aqi` and `STDDEV_SAMP`. Then we compute `aqi_z_score = (us_aqi - rolling_7d_avg_aqi) / rolling_7d_std_aqi` and flag `is_aqi_anomaly = TRUE` when `Z >= 2.0`. Because each city uses its own baseline, a spike to AQI `120` in cleaner Bengaluru (`mean ~64.9`) flags as an anomaly even though Delhi (`mean ~213.7`) sits higher daily.

### Q6. Why did you use a CTE around the window functions in `int_hourly_aqi_enriched.sql`?
**Answer:** In SQL, window functions evaluate in the `SELECT` phase, so you cannot reference a window alias (`rolling_7d_avg_aqi`, `rolling_7d_std_aqi`) inside another expression in the same `SELECT` clause. Computing the window columns in a CTE (`windowed`) first and calculating `aqi_z_score` in the outer `SELECT` avoids repeating expensive window expressions.

### Q7. How do you ensure data quality before dashboards see bad numbers?
**Answer:** `dbt build` runs **25 automated data tests**: `unique` and `not_null` on primary keys, `relationships` foreign-key tests from fact to dimension tables, `accepted_values` on EPA categories and regions, plus two singular SQL tests (`assert_valid_metric_ranges.sql` checking physical sensor bounds and `assert_unique_city_daily_summary.sql`). Any failure stops the pipeline in both Airflow and GitHub Actions CI.

### Q8. How does your streaming pipeline handle malformed or out-of-range events?
**Answer:** In `streaming/consumer.py`, every Kafka message is validated against a **Pydantic v2 `SensorEvent` contract** (`us_aqi` in `0..1000`, `relative_humidity_pct` in `0..100`, `pm2_5_ugm3 >= 0`). Valid events flush into Hive-partitioned micro-batch Parquet (`data/bronze_stream/`), while invalid JSON or out-of-bounds records are routed to a **Dead-Letter Queue** (`data/dead_letter/invalid_events.jsonl`) with the error reason and timestamp. Offsets are committed manually (`enable_auto_commit=False`) only after flush.

### Q9. What happens if an API is flaky or fails mid-run?
**Answer:** Two layers of resilience protect the pipeline:
1. Inside `ingestion/weather.py`, `urllib3.Retry(total=3, backoff_factor=1, status_forcelist=[429, 500, 502, 503, 504])` handles transient HTTP errors automatically.
2. Inside Airflow (`dags/citypulse_dag.py`), tasks configure `retries=2` with a 5-minute `retry_delay` and an `on_failure_callback` (`log_task_failure`), and `max_active_runs=1` prevents concurrent DuckDB write locks.

### Q10. Why `catchup=False` in your Airflow DAG?
**Answer:** With `start_date=datetime(2026, 1, 1)` and `schedule="0 */6 * * *"`, turning on the DAG with `catchup=True` would immediately trigger hundreds of historical runs and hammer Open-Meteo. Setting `catchup=False` runs only the latest interval, while historical backfills are handled cleanly via `ingestion/weather.py --days N`.

### Q11. Why did you choose DuckDB over Postgres or Snowflake for this project?
**Answer:** Postgres is OLTP (row-oriented), so analytical aggregations and window functions over wide tables are slower. Snowflake/BigQuery are cloud OLAP warehouses, whereas **DuckDB** is an embedded, vectorized OLAP engine that reads Parquet natively at zero cost with zero server overhead. And because all transformations are in standard **dbt SQL**, migrating to Snowflake or BigQuery is mainly swapping `profiles.yml`.

### Q12. Why decouple FastAPI + React from the warehouse instead of using Streamlit?
**Answer:** Streamlit re-runs the entire Python script on every widget interaction and mixes UI layout with query logic. Separating a **FastAPI REST backend** (`api/main.py` opening DuckDB with `read_only=True`) from a **React + TypeScript + Tailwind frontend** gives clean API contracts (`/docs` OpenAPI), zero DuckDB write-lock contention during `dbt build`, and production web UX.

### Q13. What does your GitHub Actions CI/CD actually test?
**Answer:** Every push/PR to `main` runs two jobs in `.github/workflows/ci.yml`:
1. `lint-test-dbt`: `ruff check .`, `pytest -v` (8 tests covering ingestion, streaming/DLQ, mocked Airflow DAG topology, and FastAPI endpoints), live sample ingestion (`--days 2`), `dbt build` (all 25 data tests), and `dbt docs generate`.
2. `build-frontend`: `npm ci` + `tsc --noEmit && vite build` to verify TypeScript and React bundling.

### Q14. What real analytical insights came out of your data?
**Answer:** Across the 15-day window (`2026-11-24` to `2026-12-08`, `1,785` hourly observations):
- **Delhi** averaged **213.7 AQI** (peak **265**, **340** unhealthy hours >150) — followed by **Kolkata** (**183.4**) and **Mumbai** (**166.3**).
- Southern coastal/elevated metros were dramatically cleaner: **Bengaluru** averaged **64.9 AQI** and **Chennai** **74.2 AQI**, with **0 unhealthy hours**.

### Q15. How would you scale CityPulse from 5 cities to 10,000 sensors / 100M rows/day on AWS or GCP?
**Answer:** Keep the exact same architecture and swap each local tool for its managed cloud equivalent:

| Layer | CityPulse (Free Local) | Cloud Scale (100M+ rows/day) |
|---|---|---|
| **Streaming Broker** | Redpanda (Docker) | AWS MSK / Confluent Cloud / GCP Pub/Sub |
| **Stream Processing** | Python micro-batch consumer | Spark Structured Streaming / Apache Flink |
| **Bronze Storage** | Local Hive-partitioned Parquet | Amazon S3 / GCS (`Iceberg` or `Delta Lake` for ACID) |
| **Warehouse** | DuckDB | Snowflake / BigQuery / Databricks |
| **Transformation** | dbt Core (`dbt-duckdb`) | dbt Core / dbt Cloud (`dbt-snowflake` / `dbt-bigquery`) |
| **Orchestration** | Airflow Standalone (Docker) | Astronomer / AWS MWAA / Cloud Composer |
| **Serving / UI** | FastAPI + React (Uvicorn) | ECS/Cloud Run + CloudFront/Vercel |
