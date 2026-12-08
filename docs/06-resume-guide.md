# 06 — Resume & Recruiter Guide

## 1. Plain-English Project Summary (For Cover Letters, LinkedIn & Intro Calls)

> **CityPulse** is an end-to-end data engineering and analytics platform that automatically collects hourly weather and air quality telemetry across 5 Indian metro cities, validates and models the data into a Bronze–Silver–Gold Star Schema warehouse with automated anomaly detection and 25 data quality tests, and serves insights through a FastAPI + React web dashboard—orchestrated with Apache Airflow, Redpanda (Kafka), Docker, and GitHub Actions CI/CD.

---

## 2. Ready-to-Copy Resume Bullet Points

Pick the set matching the job description you are applying to (3–4 bullets max per project on a 1-page resume).

### Option A — Data Engineer Role (Focus: Pipelines, Orchestration, Streaming, CI/CD)
- **CityPulse — End-to-End Batch & Streaming Data Platform** | *Python, DuckDB, dbt, Airflow, Kafka (Redpanda), Docker, FastAPI, React*
  - Built an automated **Medallion Lakehouse** ingesting multi-city weather & US AQI APIs into **idempotent Hive-partitioned Parquet** (`city/date`), eliminating duplicate records and filtering future forecast drift.
  - Modeled **Silver & Gold Star Schema** tables (`dim_city`, `dim_date`, `fct_hourly_air_quality`, `mart_city_daily_summary`) in **DuckDB** using **dbt Core**, adding SQL window-function **Z-score (`Z ≥ 2.0`) anomaly detection** and **25 automated data quality tests**.
  - Orchestrated 6-hourly ELT runs via an **Apache Airflow** DAG (`retries`, failure callbacks, freshness checks) in **Docker Compose** alongside a **Redpanda (Kafka)** micro-batch consumer with **Pydantic contracts** and **Dead-Letter Queue** routing.
  - Enforced code & data reliability with **GitHub Actions CI/CD** running `ruff`, `pytest` (8 tests), live `dbt build`, and TypeScript/Vite frontend builds on every push.

### Option B — Analytics Engineer Role (Focus: dbt, SQL Modeling, Data Quality, BI)
- **CityPulse — dbt & DuckDB Air Quality Analytics Warehouse** | *dbt Core, SQL, DuckDB, Python, FastAPI, TypeScript, Recharts*
  - Architected a 3-layer **dbt Core** transformation pipeline (`staging → intermediate → marts`) converting raw Hive-partitioned Parquet into a **Star Schema** with deterministic MD5 surrogate keys and `QUALIFY` deduplication.
  - Engineered **SQL window-function metrics** (`24h`/`7d` rolling AQI baselines, `LAG` hourly deltas, `DENSE_RANK` daily city rankings, and `Z ≥ 2.0` spike detection) verified by **25 schema and singular SQL data tests**.
  - Built a decoupled **FastAPI** read-only serving layer and **React + TypeScript + Tailwind** BI dashboard featuring Pearson weather correlations, a 24-hour diurnal heatmap, EPA severity breakdowns, and CSV exports.

### Option C — Data Analyst / Junior DE Role (Focus: Insights, KPIs, Automation, Visualization)
- **CityPulse — Multi-City Air Quality & Weather Intelligence Platform** | *Python, SQL, DuckDB, dbt, React, GitHub Actions*
  - Automated hourly collection and cleaning of **1,785+ weather & air quality observations** across 5 Indian metros (`Delhi`, `Mumbai`, `Bengaluru`, `Chennai`, `Kolkata`), benchmarking northern vs. southern AQI severity (`213.7` mean AQI in Delhi vs. `64.9` in Bengaluru).
  - Designed an interactive **FastAPI + React** telemetry dashboard tracking 5 executive KPIs, spatial hotspots, wind-vs-PM2.5 correlations, and statistical pollution spikes (`Z ≥ 2.0`).
  - Automated daily data refreshes, 25 SQL quality checks, and unit tests via **GitHub Actions** and **Apache Airflow**.

---

## 3. ATS Keywords Included in This Project

| Category | Keywords You Can Honestly List on Your Resume |
|---|---|
| **Languages** | Python 3.12, SQL (Window Functions, CTEs, `QUALIFY`), TypeScript |
| **Data Engineering** | ETL / ELT, Medallion Architecture (Bronze/Silver/Gold), Star Schema, Hive Partitioning, Idempotency, Backfilling, Parquet |
| **Tools & Frameworks** | dbt Core, DuckDB, Apache Airflow, Kafka / Redpanda, Pydantic, Pandas, PyArrow, Docker, Docker Compose |
| **Quality & DevOps** | Data Quality Testing, Dead-Letter Queue (DLQ), GitHub Actions CI/CD, Pytest, Ruff |
| **Backend & BI** | FastAPI, REST APIs, OpenAPI / Swagger, React, Tailwind CSS, Recharts, KPI Design |
