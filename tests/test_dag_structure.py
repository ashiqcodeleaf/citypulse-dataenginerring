"""Structural tests for Stage 5 Apache Airflow DAG without needing full Airflow installed."""
import importlib.util
import pathlib
import sys
import types


class _FakeTask:
    def __init__(self, task_id: str, **kwargs):
        self.task_id = task_id
        self.kwargs = kwargs
        self.downstream_task_ids: set[str] = set()
        if _FakeDAG.current is not None:
            _FakeDAG.current.tasks[task_id] = self

    def __rshift__(self, other):
        targets = other if isinstance(other, (list, tuple)) else [other]
        for target in targets:
            self.downstream_task_ids.add(target.task_id)
        return other


class _FakeDAG:
    current = None

    def __init__(self, dag_id: str, **kwargs):
        self.dag_id = dag_id
        self.kwargs = kwargs
        self.schedule = kwargs.get("schedule")
        self.catchup = kwargs.get("catchup")
        self.default_args = kwargs.get("default_args", {})
        self.tasks: dict[str, _FakeTask] = {}

    def __enter__(self):
        _FakeDAG.current = self
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        _FakeDAG.current = None


def test_citypulse_airflow_dag_structure():
    dag_path = pathlib.Path(__file__).resolve().parents[1] / "dags" / "citypulse_dag.py"

    airflow_mod = types.ModuleType("airflow")
    airflow_mod.DAG = _FakeDAG
    operators_mod = types.ModuleType("airflow.operators")
    bash_mod = types.ModuleType("airflow.operators.bash")
    bash_mod.BashOperator = _FakeTask
    python_mod = types.ModuleType("airflow.operators.python")
    python_mod.PythonOperator = _FakeTask

    stubs = {
        "airflow": airflow_mod,
        "airflow.operators": operators_mod,
        "airflow.operators.bash": bash_mod,
        "airflow.operators.python": python_mod,
    }
    previous = {name: sys.modules.get(name) for name in stubs}
    sys.modules.update(stubs)

    try:
        spec = importlib.util.spec_from_file_location("citypulse_dag_under_test", dag_path)
        assert spec is not None and spec.loader is not None
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        for name, old_mod in previous.items():
            if old_mod is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = old_mod

    dag = module.dag
    assert dag.dag_id == "citypulse_daily_etl"
    assert dag.schedule == "0 */6 * * *"
    assert dag.catchup is False
    assert dag.default_args["retries"] == 2
    assert set(dag.tasks.keys()) == {
        "ingest_bronze_weather",
        "dbt_build_silver_gold",
        "dbt_docs_generate",
        "verify_gold_freshness",
    }
    assert dag.tasks["ingest_bronze_weather"].downstream_task_ids == {"dbt_build_silver_gold"}
    assert dag.tasks["dbt_build_silver_gold"].downstream_task_ids == {
        "dbt_docs_generate",
        "verify_gold_freshness",
    }
