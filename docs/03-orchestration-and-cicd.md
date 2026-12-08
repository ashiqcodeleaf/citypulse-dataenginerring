# 03 — Orchestration, Docker & CI/CD

Once ingestion and SQL models work manually, production Data Engineering is all about **automation** and **reliability**: running jobs on a schedule in the right order, and blocking bad code before it breaks data.

---

## 1. Apache Airflow Orchestration (`dags/citypulse_dag.py`)

**What is Airflow?**
Apache Airflow is a workflow orchestrator. Instead of fragile cron scripts that don't know if an upstream step failed, Airflow defines a **DAG (Directed Acyclic Graph)** of tasks with explicit dependencies, automatic retries, and failure alerts.

```mermaid
flowchart LR
    T1["ingest_bronze_weather (BashOperator: weather.py --days 3)"] --> T2["dbt_build_silver_gold (BashOperator: dbt build)"]
    T2 --> T3["dbt_docs_generate (BashOperator: dbt docs generate)"]
    T2 --> T4["verify_gold_freshness (PythonOperator: DuckDB row check)"]
```

### Key Airflow Settings Explained
- `schedule="0 */6 * * *"` — Runs automatically every 6 hours (`00:00`, `06:00`, `12:00`, `18:00` UTC).
- `catchup=False` — When turned on today, it does **not** try to backfill hundreds of past 6-hour runs since `start_date` (`2026-01-01`).
- `max_active_runs=1` — Prevents two pipeline runs from writing to DuckDB (`citypulse.duckdb`) at the exact same time.
- `retries=2` + `retry_delay=timedelta(minutes=5)` — If Open-Meteo or a task blips, Airflow waits 5 minutes and retries twice before alerting.
- `on_failure_callback=log_task_failure` — Logs structured `dag_id`, `task_id`, and `execution_date` context on failure (ready to hook into Slack/Email).
- **Parallel Downstream Tasks:** Once `dbt_build_silver_gold` succeeds (which runs all 25 dbt tests), `dbt_docs_generate` and `verify_gold_freshness` run in parallel.

---

## 2. Docker & Docker Compose (`docker-compose.yml`)

Why Docker? *"It works on my machine"* fails in engineering teams. `Dockerfile.airflow` packages Python 3.12, Airflow `2.10.4`, `dbt-duckdb`, `duckdb`, `pyarrow`, and `kafka-python-ng` into a reproducible Linux container.

`docker-compose.yml` wires three containers together on one virtual network:
1. **`airflow` (`:8080`):** Runs Airflow webserver + scheduler (`airflow standalone`) with `./dags`, `./ingestion`, `./dbt`, and `./data` mounted as live volumes.
2. **`redpanda` (`:19092` external / `:9092` internal):** Single-node, Kafka-compatible streaming broker using only ~512 MB RAM (much lighter than ZooKeeper + Kafka).
3. **`redpanda-console` (`:8081`):** Web UI to inspect topics, partitions, offsets, and live JSON events visually.

---

## 3. GitHub Actions CI/CD (`.github/workflows/`)

**What is CI/CD in Data Engineering?**
- **CI (Continuous Integration):** Automatically tests every code change on `git push` or Pull Request before merging.
- **CD / Scheduled ELT:** Automatically runs pipelines or builds artifacts without manual work.

```mermaid
flowchart TD
    PUSH["git push / Pull Request to main"] --> J1["Job 1: lint-test-dbt (Ubuntu + uv + Python 3.12)"]
    PUSH --> J2["Job 2: build-frontend (Ubuntu + Node 22)"]

    J1 --> S1["ruff check . (Code Style & Import Lint)"]
    S1 --> S2["pytest -v (8 Unit, Streaming, DAG & FastAPI Tests)"]
    S2 --> S3["ingestion/weather.py --days 2 (Live Smoke Ingest)"]
    S3 --> S4["dbt build (Silver + Gold + 25 Data Quality Tests)"]
    S4 --> S5["dbt docs generate (Catalog & Lineage)"]

    J2 --> F1["npm ci"]
    F1 --> F2["npm run build (tsc --noEmit + Vite Production Bundle)"]
```

### Two Workflows in This Repo
1. **`ci.yml` (Triggered on every push / PR to `main`):**
   - Runs `ruff check .` (0 lint errors allowed).
   - Runs `pytest -v` (ingestion unit tests, Pydantic/DLQ streaming tests, mocked Airflow DAG structural tests, FastAPI endpoint tests).
   - Runs an end-to-end live pipeline check (`weather.py --days 2` → `dbt build` → `dbt docs generate`).
   - Builds the React/TypeScript frontend (`tsc --noEmit && vite build`) to prove zero TypeScript or bundler regressions.
2. **`daily_pipeline.yml` (Scheduled `0 6 * * *` + manual `workflow_dispatch`):**
   - Runs a free daily cloud ELT pipeline on GitHub's Ubuntu runners (`weather.py --days 3` → `dbt build` → `dbt docs generate`) and uploads `dbt/target/` as a downloadable artifact for 7 days.
