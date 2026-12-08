# 08 — Project Structure, Data Sources & Database Storage

This guide explains **what every folder and file in `citypulse/` is made of**, **where the data is collected from**, and **what database and storage formats hold the data**.

---

## 1. Storage & Database Flow at a Glance

```mermaid
flowchart TD
    SRC1["Open-Meteo Weather API (api.open-meteo.com)"] --> ING["ingestion/weather.py"]
    SRC2["Open-Meteo Air Quality API (air-quality-api.open-meteo.com)"] --> ING
    SRC1 --> PROD["streaming/producer.py"]
    SRC2 --> PROD

    ING -->|"Hive Parquet Overwrite"| LAKE["Data Lake: data/bronze/city=.../date=.../data.parquet"]
    PROD -->|"JSON Events"| RP["Redpanda Topic: citypulse.air_quality.raw"]
    RP --> CONS["streaming/consumer.py"]
    CONS -->|"Valid Micro-Batches"| SLAKE["Stream Lake: data/bronze_stream/city=.../date=.../batch_*.parquet"]
    CONS -->|"Invalid / Out-of-Range"| DLQ["Dead-Letter Log: data/dead_letter/invalid_events.jsonl"]

    LAKE -->|"dbt read_parquet(..., hive_partitioning=true)"| DB["DuckDB Warehouse: data/citypulse.duckdb"]
    SEED["dbt/seeds/cities_metadata.csv"] -->|"dbt seed"| DB
    DB -->|"Schema: silver (Views + Seed)"| SIL["stg_weather_air_quality & int_hourly_aqi_enriched"]
    SIL -->|"Schema: gold (Materialized Tables)"| GLD["dim_city, dim_date, fct_hourly_air_quality, mart_city_daily_summary"]
    GLD -->|"read_only=True"| API["FastAPI Backend (api/main.py)"]
    API -->|"JSON + SPA"| UI["React + TypeScript UI (:8000)"]
```

---

## 2. Complete Folder & File Breakdown

| Folder / File | What It Is Made Of | Exact Purpose |
|---|---|---|
| `ingestion/` | `weather.py` | **Batch Extractor & Loader.** Calls Open-Meteo APIs with HTTP retries (`urllib3.Retry`), filters out future forecast hours (`time <= now_utc`), deduplicates on `time`, and writes idempotent Hive-partitioned Parquet files. |
| `data/` *(gitignored)* | `bronze/`, `bronze_stream/`, `dead_letter/`, `citypulse.duckdb` | **Local Lakehouse & Warehouse Storage.** Excluded from Git via `.gitignore` because every file in `data/` can be recreated deterministically from code. |
| `dbt/` | `dbt_project.yml`, `profiles.yml`, `macros/`, `seeds/`, `models/`, `tests/` | **SQL Transformation & Data Quality Engine.** Connects to `data/citypulse.duckdb` via `dbt-duckdb`, builds `silver` views and `gold` Star Schema tables, runs **25 automated data tests**, and generates lineage docs (`dbt/target/`). |
| `api/` | `__init__.py`, `warehouse.py`, `main.py` | **FastAPI REST Backend.** Opens `data/citypulse.duckdb` in `read_only=True` mode, runs parameterized SQL queries, serves `/api/*` JSON + CSV exports + `/docs` Swagger UI, and hosts the built React SPA (`frontend/dist/`). |
| `frontend/` | `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/` | **Production Web UI.** Built with React 19, TypeScript, Tailwind CSS v4, Recharts, and Lucide icons. `src/App.tsx` renders 4 views (`Overview`, `Weather & Diurnal`, `Anomaly Radar`, `Lineage & Warehouse`) backed by `src/components/` (`IndiaTelemetryMap`, `DiurnalHeatmap`, `MedallionLineage`). |
| `dags/` | `citypulse_dag.py` | **Apache Airflow Orchestration.** Defines the `citypulse_daily_etl` DAG (`0 */6 * * *`) chaining `ingest_bronze_weather >> dbt_build_silver_gold >> [dbt_docs_generate, verify_gold_freshness]`. |
| `streaming/` | `schema.py`, `producer.py`, `consumer.py` | **Real-Time Event Layer.** Uses a Pydantic v2 `SensorEvent` contract, publishes live or simulated events to Redpanda/Kafka, and consumes micro-batches into Parquet while routing bad payloads to a Dead-Letter Queue. |
| `tests/` | `test_ingestion.py`, `test_streaming.py`, `test_dag_structure.py`, `test_api.py` | **Pytest Suite (8 Tests).** Verifies ingestion idempotency, streaming bounds + DLQ routing, Airflow DAG topology (via mocked stubs), and FastAPI endpoint responses. |
| `.github/workflows/` | `ci.yml`, `daily_pipeline.yml` | **GitHub Actions CI/CD.** Runs `ruff`, `pytest`, sample ingestion, `dbt build` (25 tests), and `npm run build` on every push/PR, plus a daily cloud ELT job. |
| `docs/` | `README.md`, `01`–`08` Markdown guides | **Beginner-to-Interview Documentation.** Architecture, pipeline internals, Airflow/CI, runbook, 15+ interview Q&As, resume bullets, scoring math, and storage structure. |
| `images/` | `01-overview-dashboard.png` – `05-api-swagger.png` | **Project Visual Showcase.** Live screenshots of all 4 dashboard views plus FastAPI Swagger embedded in `README.md`. |
| Root Config Files | `Dockerfile.airflow`, `docker-compose.yml`, `pyproject.toml`, `requirements.txt`, `.gitignore` | Container image for Airflow, 3-service Compose stack (`airflow`, `redpanda`, `redpanda-console`), `ruff`/`pytest` config, Python dependencies, and Git ignore rules. |

---

## 3. Where Is Data Collected From?

CityPulse collects **100% free, no-API-key public environmental telemetry** plus a small curated city reference table:

1. **Open-Meteo Weather Forecast API** (`https://api.open-meteo.com/v1/forecast`)
   - Collects hourly `temperature_2m` (°C), `relative_humidity_2m` (%), and `wind_speed_10m` (km/h) in UTC.
2. **Open-Meteo Air Quality API** (`https://air-quality-api.open-meteo.com/v1/air-quality`)
   - Collects hourly `pm2_5` (µg/m³), `pm10` (µg/m³), and `us_aqi` (US EPA Air Quality Index) in UTC.
3. **5 Monitored Indian Metro Coordinates** (configured in `ingestion/weather.py`):
   - `delhi` `(28.61, 77.21)` · `mumbai` `(19.08, 72.88)` · `bengaluru` `(12.97, 77.59)` · `chennai` `(13.08, 80.27)` · `kolkata` `(22.57, 88.36)`
4. **Curated City Reference Seed** (`dbt/seeds/cities_metadata.csv`)
   - Static metadata loaded into `silver.cities_metadata` (`city_id`, `city_name`, `state`, `region`, `latitude`, `longitude`, `population_millions`, `climate_zone`).
5. **Streaming Producer (`streaming/producer.py`)**
   - Polls Open-Meteo for the latest hour (or generates synthetic sensor telemetry with `--simulate`) and publishes JSON `SensorEvent` records to Kafka/Redpanda topic `citypulse.air_quality.raw`.

---

## 4. What Database & Storage Formats Are Used?

CityPulse uses a **two-tier open-source lakehouse storage design** (no cloud account or external database server required):

### Tier 1 — Parquet Data Lake (Files on Disk)
- **Batch Raw Lake (`data/bronze/city=<city>/date=<YYYY-MM-DD>/data.parquet`):**
  - Columnar Apache Parquet files partitioned by `city` and UTC `date`.
  - Contains `time`, `temperature_2m`, `relative_humidity_2m`, `wind_speed_10m`, `pm2_5`, `pm10`, `us_aqi`, and `_ingested_at`.
  - `city` and `date` live in folder paths so DuckDB performs partition pruning without duplicate columns.
- **Streaming Micro-Batch Lake (`data/bronze_stream/city=<city>/date=<YYYY-MM-DD>/batch_<ts>.parquet`):**
  - Validated `SensorEvent` batches flushed by `streaming/consumer.py`.
- **Dead-Letter Queue (`data/dead_letter/invalid_events.jsonl`):**
  - Append-only JSON Lines file storing rejected payloads, Pydantic validation errors, and `failed_at_utc`.

### Tier 2 — DuckDB Analytical Warehouse (`data/citypulse.duckdb`)
**What database is it?** **DuckDB**—an embedded, vectorized **OLAP (Online Analytical Processing)** SQL database stored in a single local file (`data/citypulse.duckdb`). Think of it like *"SQLite, but built for fast columnar analytics and Parquet files."*

Inside `data/citypulse.duckdb`, dbt organizes objects into two schemas:

| Schema | Object | Materialization | Verified Row Count | What It Holds |
|---|---|---|---|---|
| `silver` | `cities_metadata` | Table (dbt seed) | `5` | Static geographic, regional, population, and climate metadata |
| `silver` | `stg_weather_air_quality` | View | `1,785` | Reads Bronze Parquet directly (`read_parquet`), casts types, builds MD5 `observation_id`, deduplicates with `QUALIFY` |
| `silver` | `int_hourly_aqi_enriched` | View | `1,785` | Adds US EPA categories, 24h & 7d rolling averages, hourly delta, Z-score, and `is_aqi_anomaly` flag |
| `gold` | `dim_city` | Table | `5` | City dimension (`city_id` PK) |
| `gold` | `dim_date` | Table | `15` | Calendar dimension (`date_key` PK, weekday/weekend flags) |
| `gold` | `fct_hourly_air_quality` | Table | `1,785` | Fact table at `(city, hour)` grain with weather, AQI, baselines, and anomaly flags |
| `gold` | `mart_city_daily_summary` | Table | `75` | Daily aggregated KPIs (`5 cities × 15 dates`), unhealthy hours, anomaly hours, and `daily_aqi_rank` |

**Read-Lock Safety:** Whenever `api/warehouse.py` serves dashboard requests, it opens `data/citypulse.duckdb` using `duckdb.connect(str(DB_PATH), read_only=True)`, so `dbt build` or Airflow runs never collide with API reads.
