# CityPulse — End-to-End Air Quality & Weather Data Platform

A 100% free, production-style Data Engineering & Full-Stack Analytics platform tracking hourly weather and US Air Quality Index (AQI) telemetry across 5 Indian metro cities (`Delhi`, `Mumbai`, `Bengaluru`, `Chennai`, `Kolkata`).

## Screenshots (`images/`)

### 1. Overview & Trends (`?tab=overview`)
Hourly US AQI trajectory, 24h rolling averages, `Z ≥ 2.0` anomaly diamond markers, City Pollution Leaderboard, and India Spatial Telemetry Map:

![CityPulse Overview Dashboard](images/01-overview-dashboard.png)

### 2. Weather & Diurnal Patterns (`?tab=weather`)
Meteorological driver scatter plot with live Pearson `r` (`-0.60` wind-vs-AQI correlation) and 24-hour City × UTC Hour Diurnal Cycle Matrix:

![CityPulse Weather and Diurnal View](images/02-weather-diurnal.png)

### 3. Anomaly Radar & EPA Severity (`?tab=anomalies`)
100% stacked US EPA severity composition, 7-day rolling Z-score radar (`Z = 2.0` threshold), and searchable spike log:

![CityPulse Anomaly Radar View](images/03-anomaly-radar.png)

### 4. Medallion Lineage & Gold Warehouse Explorer (`?tab=warehouse`)
End-to-end 5-stage pipeline lineage, DuckDB Gold table inventory, interactive table browser, and one-click CSV export:

![CityPulse Lineage and Warehouse Explorer](images/04-lineage-warehouse.png)

### 5. FastAPI Swagger / OpenAPI Docs (`/docs`)
![CityPulse FastAPI Swagger](images/05-api-swagger.png)

---

## Documentation & Interview Prep (`docs/`)

New to Data Engineering or preparing for interviews? Read the full guide set in `docs/`:
- [Documentation Index](docs/README.md)
- [01 — Problem, Architecture & Tech Stack](docs/01-problem-and-architecture.md)
- [02 — Data Pipeline Deep Dive (Bronze, Silver, Gold & Streaming)](docs/02-data-pipeline-deep-dive.md)
- [03 — Orchestration (Airflow), Docker & CI/CD](docs/03-orchestration-and-cicd.md)
- [04 — Step-by-Step Runbook](docs/04-how-to-run.md)
- [05 — Data Engineering Interview Playbook (15+ Q&As & Cloud Scaling)](docs/05-interview-prep.md)
- [06 — Resume & Recruiter Guide](docs/06-resume-guide.md)
- [07 — Scoring Formulas, Interactive Modes & Data Processing Logic](docs/07-scoring-and-processing-logic.md)
- [08 — Project Structure, Data Sources & Database Storage](docs/08-project-structure-and-storage.md)

---

## Architecture

```mermaid
flowchart LR
    API["Open-Meteo Weather & AQI APIs"] --> ING["Batch Ingestion: ingestion/weather.py"]
    API --> PROD["Streaming Producer: streaming/producer.py"]
    PROD --> RP["Redpanda / Kafka Topic"]
    RP --> CONS["Micro-Batch Consumer: streaming/consumer.py"]
    CONS -->|"Valid Events"| BSTR["Bronze Stream Parquet"]
    CONS -->|"Invalid Payloads"| DLQ["Dead-Letter JSONL"]
    ING --> BRZ["Bronze Hive-Partitioned Parquet"]
    BRZ --> SIL["dbt Silver Views + Seed"]
    SIL --> GLD["dbt Gold Star Schema in DuckDB"]
    GLD --> FAST["FastAPI REST Backend: api/main.py"]
    FAST --> UI["React + TypeScript + Tailwind UI"]
    AF["Apache Airflow DAG"] -.->|"orchestrates"| ING
    AF -.->|"orchestrates"| GLD
    CI["GitHub Actions CI/CD"] -.->|"ruff + pytest + dbt + vite"| UI
```

## Tech Stack (100% Free / Open Source)
- **Ingestion & Validation:** Python 3.12, `requests` (exponential backoff retries), `pandas`, `pyarrow`, `pydantic`
- **Streaming:** Redpanda (Kafka-compatible broker) + `kafka-python-ng` + Dead-Letter Queue (`data/dead_letter/`)
- **Lakehouse & Warehouse:** Hive-partitioned Parquet + **DuckDB**
- **Transformation & Data Quality:** **dbt Core** (`dbt-duckdb`), Star Schema, 24h/7d rolling window baselines, Z-score anomaly detection, **25 automated dbt data tests**
- **Backend API:** **FastAPI** + **Uvicorn** (`api/main.py`, `api/warehouse.py`) with OpenAPI Swagger at `/docs`
- **Frontend BI:** **React 19** + **TypeScript** + **Tailwind CSS v4** + **Recharts** + **Vite** (`frontend/`)
- **Orchestration:** **Apache Airflow** (`dags/citypulse_dag.py`, `Dockerfile.airflow`, `docker-compose.yml`)
- **CI/CD & Testing:** **Ruff**, **Pytest** (8 tests), **GitHub Actions** (`.github/workflows/ci.yml` & `daily_pipeline.yml`)

## Quickstart (Local Windows / `uv`)

```powershell
# 1. Create Python virtual environment & install backend/pipeline dependencies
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

# 4. Build the production React frontend
cd frontend
npm install
npm run build
cd ..

# 5. Launch unified FastAPI + React telemetry app (http://localhost:8000)
.venv\Scripts\uvicorn.exe api.main:app --host 0.0.0.0 --port 8000
```

- **Telemetry Dashboard:** `http://localhost:8000`
- **Swagger / OpenAPI Docs:** `http://localhost:8000/docs`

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

## Warehouse Models (`data/citypulse.duckdb`)
- **Silver (`silver`):** `cities_metadata` (seed), `stg_weather_air_quality` (MD5 `observation_id`, `QUALIFY` deduplication), `int_hourly_aqi_enriched` (US EPA categories, 24h/7d rolling averages, Z-score anomaly flag `Z ≥ 2.0`)
- **Gold (`gold` Star Schema):** `dim_city`, `dim_date`, `fct_hourly_air_quality` (1,785 rows), `mart_city_daily_summary` (75 rows with `daily_aqi_rank`)

## Resume Bullet Points
- Built an end-to-end **Medallion Lakehouse** ingesting multi-city weather & US AQI telemetry from Open-Meteo APIs into **idempotent Hive-partitioned Parquet** and **DuckDB**, modeled via **dbt Core** into a Gold Star Schema (`dim_city`, `dim_date`, `fct_hourly_air_quality`, `mart_city_daily_summary`).
- Implemented **SQL window-function anomaly detection** (24h/7d rolling baselines and `Z ≥ 2.0` spike flags) alongside **25 automated dbt data quality tests** and a **GitHub Actions CI/CD pipeline** (`ruff`, `pytest`, `dbt build`, and `vite build`).
- Engineered an **Apache Airflow** orchestration DAG, a **Redpanda (Kafka)** micro-batch streaming pipeline with **Pydantic schema contracts** and **Dead-Letter Queue** routing, and a decoupled **FastAPI + React/TypeScript/Tailwind** observability dashboard.
