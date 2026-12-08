# 04 — Step-by-Step Runbook

All commands below assume you open PowerShell inside the project root:

```powershell
cd C:\Users\asiqi\OneDrive\Desktop\Collage\citypulse
```

---

## 1. First-Time Local Environment Setup

Requires [`uv`](https://docs.astral.sh/uv/) and Node.js (`v22+`):

```powershell
# Python 3.12 virtual environment + all backend/DE packages
uv python install 3.12
uv venv --python 3.12 .venv
uv pip install --python .venv\Scripts\python.exe -r requirements.txt

# Build React + TypeScript + Tailwind frontend
cd frontend
npm install
npm run build
cd ..
```

---

## 2. Run the Batch ETL & dbt Warehouse

```powershell
# Step 1: Ingest 14 days of hourly weather + AQI into Bronze Parquet
.\.venv\Scripts\python.exe ingestion/weather.py --days 14

# Step 2: Build Silver views + Gold Star Schema + run all 25 dbt data tests
cd dbt
..\.venv\Scripts\dbt.exe build --profiles-dir . --no-version-check
..\.venv\Scripts\dbt.exe docs generate --profiles-dir . --no-version-check
cd ..
```

*Expected output:* `total_rows=1785` from ingestion, and `Done. PASS=32 WARN=0 ERROR=0 SKIP=0` from `dbt build`.

---

## 3. Launch the Full-Stack Telemetry Dashboard (FastAPI + React)

```powershell
.\.venv\Scripts\uvicorn.exe api.main:app --host 0.0.0.0 --port 8000
```

- **Dashboard UI:** `http://localhost:8000`
- **Swagger / OpenAPI Explorer:** `http://localhost:8000/docs`

*(Optional dev mode with hot reload: run `uvicorn` on `:8000` in one terminal and `cd frontend; npm run dev` on `:5173` in a second terminal—Vite proxies `/api/*` automatically.)*

---

## 4. Run Linting, Automated Tests & Local Streaming Demo (No Docker Needed)

```powershell
# Lint check (Ruff)
.\.venv\Scripts\ruff.exe check .

# Full test suite (Pytest: ingestion, streaming/DLQ, Airflow DAG, FastAPI)
.\.venv\Scripts\pytest.exe -v

# Streaming dry-run producer (validates 5 simulated events without a broker)
.\.venv\Scripts\python.exe streaming/producer.py --simulate --dry-run

# Streaming local micro-batch + Dead-Letter Queue demo (5 valid + 1 bad record)
.\.venv\Scripts\python.exe streaming/consumer.py --demo-local
```

---

## 5. Run Apache Airflow + Redpanda in Docker

1. Start **Docker Desktop** and wait until the engine is green.
2. Start the services:
   ```powershell
   docker compose up -d --build
   ```
3. Access the UIs:
   - **Airflow UI:** `http://localhost:8080` (enable & trigger `citypulse_daily_etl`)
   - **Redpanda Console:** `http://localhost:8081`
4. Stream live events through Redpanda:
   ```powershell
   .\.venv\Scripts\python.exe streaming/producer.py --simulate --count 3 --interval 2
   .\.venv\Scripts\python.exe streaming/consumer.py --batch-size 5 --max-messages 15
   ```
5. Stop containers when done:
   ```powershell
   docker compose down
   ```

---

## 6. Common Troubleshooting

| Issue | Fix |
|---|---|
| `dbt` says `No files found that match ../data/bronze/...` | Always run `dbt` from inside the `dbt/` folder (`cd dbt`) so relative paths resolve to `../data/`. |
| DuckDB lock error while running `dbt build` | Ensure no other process holds a **write** lock; FastAPI opens `citypulse.duckdb` with `read_only=True`. |
| `docker compose` fails to connect to pipe | Open **Docker Desktop** first and wait for it to finish starting. |
