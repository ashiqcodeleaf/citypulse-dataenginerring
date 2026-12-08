# CityPulse — End-to-End Air Quality & Weather Data Platform

A 100% free, production-style Data Engineering & Analytics platform tracking hourly weather and US Air Quality Index (AQI) telemetry across 5 Indian metro cities (`Delhi`, `Mumbai`, `Bengaluru`, `Chennai`, `Kolkata`).

## Architecture

```mermaid
flowchart LR
    API[Open-Meteo Weather & AQI APIs] --> ING[Batch Ingestion: ingestion/weather.py]
    API --> PROD[Streaming Producer: streaming/producer.py]
    PROD --> RP[Redpanda / Kafka Topic]
    RP --> CONS[Micro-Batch Consumer: streaming/consumer.py]
    CONS -->|Valid Events| BSTR[Bronze Stream Parquet]
    CONS -->|Invalid Payloads| DLQ[Dead-Letter JSONL]
    ING --> BRZ[Bronze Hive-Partitioned Parquet]
    BRZ --> SIL[dbt Silver Views + Seed]
    SIL --> GLD[dbt Gold Star Schema in DuckDB]
    GLD --> DASH[Streamlit + Plotly Dashboard]
    AF[Apache Airflow DAG] -.orchestrates.-> ING
    AF -.orchestrates.-> GLD
    CI[GitHub Actions CI/CD] -.lint + pytest + dbt tests.-> GLD
```

## Tech Stack (100% Free / Open Source)
- **Ingestion & Validation:** Python 3.12, `requests` (exponential backoff retries), `pandas`, `pyarrow`, `pydantic`
- **Streaming:** Redpanda (Kafka-compatible broker) + `kafka-python-ng` + Dead-Letter Queue (`data/dead_letter/`)
- **Lakehouse & Warehouse:** Hive-partitioned Parquet + **DuckDB**
- **Transformation & Data Quality:** **dbt Core** (`dbt-duckdb`), Star Schema, 24h/7d rolling window baselines, Z-score anomaly detection, **25 automated dbt data tests**
- **Orchestration:** **Apache Airflow** (`dags/citypulse_dag.py`, `Dockerfile.airflow`, `docker-compose.yml`)
- **Analytics BI:** **Streamlit** + **Plotly** dark-slate telemetry dashboard (`dashboard/app.py`)
- **CI/CD & Testing:** **Ruff**, **Pytest** (7 tests), **GitHub Actions** (`.github/workflows/ci.yml` & `daily_pipeline.yml`)

## Quickstart (Local Windows / `uv`)

```powershell
# 1. Create virtual environment & install dependencies
uv python install 3.12
uv venv --python 3.12 .venv
uv pip install --python .venv\Scripts\python.exe -r requirements.txt

# 2. Run Stage 1 Bronze batch ingestion (14-day backfill)
.venv\Scripts\python.exe ingestion/weather.py --days 14

# 3. Run Stage 2 dbt Silver/Gold build, 25 data tests, and docs catalog
cd dbt
..\.venv\Scripts\dbt.exe build --profiles-dir . --no-version-check
..\.venv\Scripts\dbt.exe docs generate --profiles-dir . --no-version-check
cd ..

# 4. Launch Stage 3 Streamlit Analytics Dashboard (http://localhost:8501)
.venv\Scripts\streamlit.exe run dashboard/app.py --server.port 8501
```

## Streaming & Quality Checks (Local, No Docker Required)

```powershell
# Run Ruff linter and Pytest suite
.venv\Scripts\ruff.exe check .
.venv\Scripts\pytest.exe -v

# Dry-run simulated Kafka producer & run local micro-batch + Dead-Letter Queue demo
.venv\Scripts\python.exe streaming/producer.py --simulate --dry-run
.venv\Scripts\python.exe streaming/consumer.py --demo-local
```

## Docker Stack (Airflow + Redpanda + Redpanda Console)

Start Docker Desktop, then run:

```powershell
docker compose up -d --build
```

- **Airflow UI:** `http://localhost:8080` (`citypulse_daily_etl` DAG scheduled every 6 hours)
- **Redpanda Console:** `http://localhost:8081` (Kafka topic `citypulse.air_quality.raw`)

Stream live or simulated events into Redpanda:

```powershell
.venv\Scripts\python.exe streaming/producer.py --simulate --count 3 --interval 2
.venv\Scripts\python.exe streaming/consumer.py --batch-size 5 --max-messages 15
```

## Warehouse Models (`data/citypulse.duckdb`)
- **Silver (`silver`):** `cities_metadata` (seed), `stg_weather_air_quality` (MD5 `observation_id`, `QUALIFY` deduplication), `int_hourly_aqi_enriched` (US EPA categories, 24h/7d rolling averages, Z-score anomaly flag `Z ≥ 2.0`)
- **Gold (`gold` Star Schema):** `dim_city`, `dim_date`, `fct_hourly_air_quality` (1,785 rows), `mart_city_daily_summary` (75 rows with `daily_aqi_rank`)

## Resume Bullet Points
- Built an end-to-end **Medallion Lakehouse** ingesting multi-city weather & US AQI telemetry from Open-Meteo APIs into **idempotent Hive-partitioned Parquet** and **DuckDB**, modeled via **dbt Core** into a Gold Star Schema (`dim_city`, `dim_date`, `fct_hourly_air_quality`, `mart_city_daily_summary`).
- Implemented **SQL window-function anomaly detection** (24h/7d rolling baselines and `Z ≥ 2.0` spike flags) alongside **25 automated dbt data quality tests** and a **7-test Pytest + Ruff CI/CD pipeline** in GitHub Actions.
- Engineered an **Apache Airflow** orchestration DAG (`citypulse_daily_etl`) and a **Redpanda (Kafka)** streaming micro-batch pipeline with **Pydantic schema contracts** and **Dead-Letter Queue** routing, powering an interactive **Streamlit + Plotly** BI dashboard.
