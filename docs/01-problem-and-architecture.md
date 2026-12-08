# 01 — Problem, Architecture & Tech Stack

## 1. What Problem Does CityPulse Solve?

Suppose a city planner, health app, or analytics team wants to answer questions like:
- *"Which Indian metro had the worst air quality over the last 14 days?"*
- *"Does higher wind speed actually clear PM2.5 pollution, and at what hour of the day does air quality peak?"*
- *"Did Delhi or Chennai experience an unusual pollution spike today compared to its 7-day baseline?"*

If you only call a free weather API once in a notebook, you hit **five real-world data engineering problems**:
1. **Volatile raw data:** APIs only keep short rolling windows and return nested JSON—not queryable analytics tables.
2. **Duplicate data on re-runs:** Re-running a naive script creates duplicate rows for the same city and hour.
3. **Silent data corruption:** Missing values, future forecast hours mixed into past observations, or negative sensor glitches break charts silently.
4. **Slow, tangled queries:** Mixing raw API parsing with business KPIs in one script makes every dashboard slow and fragile.
5. **Manual execution:** Having to run scripts by hand means the data goes stale and nobody trusts it.

**CityPulse solves all five** by turning raw Open-Meteo APIs into an automated, tested, layered **Medallion Lakehouse** served through a REST API and interactive dashboard—at **\$0 cost**.

---

## 2. End-to-End Architecture

```mermaid
flowchart LR
    API["Open-Meteo Weather & AQI APIs (Free, No Key)"] --> ING["Batch Ingestion (ingestion/weather.py)"]
    API --> PROD["Streaming Producer (streaming/producer.py)"]

    PROD --> RP["Redpanda / Kafka Broker (citypulse.air_quality.raw)"]
    RP --> CONS["Micro-Batch Consumer (streaming/consumer.py)"]
    CONS -->|"Valid JSON + Bounds"| BSTR["Bronze Stream Parquet (data/bronze_stream/)"]
    CONS -->|"Invalid / Out-of-Range"| DLQ["Dead-Letter Queue (data/dead_letter/*.jsonl)"]

    ING -->|"Idempotent Hive Overwrite"| BRZ["Bronze Lake: Hive-Partitioned Parquet (city=.../date=...)"]
    BRZ -->|"dbt Silver Views + Seed"| SIL["Silver Layer: Typed, Deduplicated & Z-Score Enriched"]
    SIL -->|"dbt Materialized Tables + 25 Tests"| GLD["Gold Star Schema in DuckDB (dim_*, fct_*, mart_*)"]

    GLD -->|"Read-Only SQL"| FAST["FastAPI Backend (api/main.py)"]
    FAST -->|"JSON + Static SPA"| UI["React + TypeScript + Tailwind UI (:8000)"]

    AF["Apache Airflow DAG (0 */6 * * *)"] -.->|"Orchestrates"| ING
    AF -.->|"Orchestrates"| GLD
    CI["GitHub Actions CI/CD"] -.->|"Ruff + Pytest + dbt build + Vite build"| GLD
```

---

## 3. What Was Used, Why It Was Used, and What It Resolves

| Layer | Tool / File | Why We Used It | What Problem It Resolves |
|---|---|---|---|
| **Data Source** | Open-Meteo Forecast & Air Quality APIs | Free, reliable, hourly weather + PM2.5 + PM10 + US AQI with no API key or billing | Gives live, real-world multi-city time-series data at zero cost |
| **Batch Ingestion** | Python + `requests` + `urllib3.Retry` ([`ingestion/weather.py`](../ingestion/weather.py)) | Exponential backoff retries + structured logging + `--days` backfill CLI | Prevents pipeline crashes on transient `429`/`5xx` API errors and enables historical backfills |
| **Lake Storage** | Hive-partitioned Parquet (`pyarrow`) | Columnar compression + folder partitioning (`city=.../date=.../data.parquet`) | Cuts storage size and lets query engines skip irrelevant folders (partition pruning) |
| **Streaming** | Redpanda + `kafka-python-ng` + Pydantic ([`streaming/`](../streaming/)) | Lightweight Kafka-compatible broker + strict `SensorEvent` contract | Decouples live event producers from storage and isolates bad records in a Dead-Letter Queue |
| **Warehouse** | DuckDB (`data/citypulse.duckdb`) | Embedded, vectorized analytical SQL engine (OLAP) with zero server setup | Queries Parquet and Star Schema tables in milliseconds locally for free |
| **Transformation & Quality** | dbt Core + `dbt-duckdb` ([`dbt/`](../dbt/)) | Version-controlled SQL models, DAG lineage, and declarative data tests | Separates Bronze/Silver/Gold logic cleanly and catches nulls, duplicates, or bad ranges automatically |
| **Orchestration** | Apache Airflow + Docker ([`dags/citypulse_dag.py`](../dags/citypulse_dag.py)) | Industry-standard DAG scheduler with task dependencies, retries, and alerts | Eliminates manual script runs and enforces `Ingest → Transform → Docs & Freshness Check` order |
| **Backend API** | FastAPI + Uvicorn ([`api/main.py`](../api/main.py)) | Typed Python REST API with auto-generated `/docs` Swagger UI | Decouples the database from the frontend and exposes clean `/api/*` endpoints + CSV exports |
| **Frontend BI** | React 19 + TypeScript + Tailwind + Recharts ([`frontend/`](../frontend/)) | Production web UI with dark telemetry design and interactive charts | Replaces notebook/prototype screens with a fast, filterable executive analytics product |
| **CI/CD** | Ruff + Pytest + GitHub Actions ([`.github/workflows/`](../.github/workflows/)) | Free automated code linting, unit tests, dbt build, and frontend build | Guarantees broken SQL, Python bugs, or UI build errors never reach `main` |

---

## 4. How Data Updates Over Time

A common interview question is: *"How does new data flow into your warehouse without creating duplicates?"*

CityPulse handles updates through **three complementary patterns**:

1. **Scheduled Incremental Overwrite (Every 6 Hours via Airflow / Daily via GitHub Actions):**
   - `ingestion/weather.py --days 3` fetches the last 3 days of hourly weather + AQI (catching any late corrections from Open-Meteo).
   - It groups rows by `(city, date)` and **overwrites** `data/bronze/city=<city>/date=<YYYY-MM-DD>/data.parquet`.
   - Then `dbt build` refreshes the Silver views and rebuilds the Gold Star Schema tables in DuckDB.
   - Because each partition is overwritten atomically and Silver applies `QUALIFY ROW_NUMBER() ... = 1`, **zero duplicate rows can ever appear**.

2. **Historical Backfill (On-Demand):**
   - Passing `--days 14` (or up to `--days 90`) backfills historical date partitions using the exact same idempotent code path.

3. **Real-Time Event Micro-Batching (Streaming Layer):**
   - `streaming/producer.py` pushes live JSON `SensorEvent` payloads to the Kafka/Redpanda topic `citypulse.air_quality.raw` keyed by `city_id`.
   - `streaming/consumer.py` validates each payload with Pydantic: valid batches flush to `data/bronze_stream/city=.../date=.../batch_*.parquet`, while malformed payloads go straight to `data/dead_letter/invalid_events.jsonl` without crashing the stream.
