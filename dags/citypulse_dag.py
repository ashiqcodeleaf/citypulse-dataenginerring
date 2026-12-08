"""Apache Airflow DAG orchestrating CityPulse Bronze ingestion and dbt Silver/Gold builds."""
import logging
import os
from datetime import datetime, timedelta

from airflow import DAG
from airflow.operators.bash import BashOperator
from airflow.operators.python import PythonOperator

logger = logging.getLogger("citypulse.airflow")

PROJECT_ROOT = os.environ.get("CITYPULSE_PROJECT_DIR", "/opt/airflow/project")
DUCKDB_PATH = os.path.join(PROJECT_ROOT, "data", "citypulse.duckdb")


def log_task_failure(context: dict) -> None:
    """Log structured failure alert context for failed Airflow tasks."""
    task_instance = context.get("task_instance")
    dag_id = getattr(task_instance, "dag_id", "unknown")
    task_id = getattr(task_instance, "task_id", "unknown")
    execution_date = context.get("execution_date")
    logger.error(
        "Airflow task failed | dag_id=%s | task_id=%s | execution_date=%s",
        dag_id,
        task_id,
        execution_date,
    )


def verify_gold_freshness() -> dict[str, str | int]:
    """Verify Gold fact table is populated and log latest observed UTC timestamp."""
    import duckdb

    if not os.path.exists(DUCKDB_PATH):
        raise FileNotFoundError(f"DuckDB warehouse missing at {DUCKDB_PATH}")

    with duckdb.connect(DUCKDB_PATH, read_only=True) as con:
        row_count, latest_utc = con.execute(
            """
            select count(*), max(observed_at_utc)
            from gold.fct_hourly_air_quality
            """
        ).fetchone()

    if not row_count or row_count <= 0:
        raise ValueError("gold.fct_hourly_air_quality has 0 rows after dbt build")

    logger.info("Gold freshness verified | rows=%d | latest_utc=%s", row_count, latest_utc)
    return {"row_count": int(row_count), "latest_utc": str(latest_utc)}


default_args = {
    "owner": "citypulse",
    "retries": 2,
    "retry_delay": timedelta(minutes=5),
    "on_failure_callback": log_task_failure,
}

with DAG(
    dag_id="citypulse_daily_etl",
    description="Ingest Open-Meteo Bronze Parquet, build dbt Silver/Gold, and verify freshness.",
    default_args=default_args,
    schedule="0 */6 * * *",
    start_date=datetime(2026, 1, 1),
    catchup=False,
    max_active_runs=1,
    tags=["citypulse", "etl", "dbt", "duckdb"],
) as dag:
    ingest_bronze_weather = BashOperator(
        task_id="ingest_bronze_weather",
        bash_command=f"python {PROJECT_ROOT}/ingestion/weather.py --days 3",
    )

    dbt_build_silver_gold = BashOperator(
        task_id="dbt_build_silver_gold",
        bash_command=f"cd {PROJECT_ROOT}/dbt && dbt build --profiles-dir . --no-version-check",
    )

    dbt_docs_generate = BashOperator(
        task_id="dbt_docs_generate",
        bash_command=(
            f"cd {PROJECT_ROOT}/dbt && dbt docs generate --profiles-dir . --no-version-check"
        ),
    )

    verify_gold_freshness_task = PythonOperator(
        task_id="verify_gold_freshness",
        python_callable=verify_gold_freshness,
    )

    ingest_bronze_weather >> dbt_build_silver_gold >> [
        dbt_docs_generate,
        verify_gold_freshness_task,
    ]
