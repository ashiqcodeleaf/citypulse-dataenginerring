"""FastAPI application serving Gold warehouse telemetry APIs and the React SPA."""
import pathlib
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from api.warehouse import (
    export_table_csv,
    get_daily,
    get_hourly,
    get_metadata,
    get_warehouse_stats,
)

ROOT_DIR = pathlib.Path(__file__).resolve().parents[1]
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"

app = FastAPI(
    title="CityPulse Telemetry API",
    description="REST API over the CityPulse DuckDB Gold Star Schema warehouse.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict[str, str]:
    """Return service health and active warehouse layer."""
    return {"status": "ok", "warehouse": "duckdb-gold"}


@app.get("/api/metadata")
def metadata() -> dict:
    """Return monitored cities, date bounds, and ingestion freshness."""
    return get_metadata()


@app.get("/api/hourly")
def hourly(
    cities: Annotated[list[str] | None, Query()] = None,
    start_date: str | None = None,
    end_date: str | None = None,
) -> list[dict]:
    """Return filtered hourly air quality & weather facts."""
    return get_hourly(cities=cities, start_date=start_date, end_date=end_date)


@app.get("/api/daily")
def daily(
    cities: Annotated[list[str] | None, Query()] = None,
    start_date: str | None = None,
    end_date: str | None = None,
) -> list[dict]:
    """Return filtered daily city summary KPIs."""
    return get_daily(cities=cities, start_date=start_date, end_date=end_date)


@app.get("/api/warehouse")
def warehouse() -> list[dict]:
    """Return Gold warehouse table inventory and freshness metadata."""
    return get_warehouse_stats()


@app.get("/api/export/{table_name}")
def export_csv(table_name: str) -> Response:
    """Download an allowlisted Gold table as CSV."""
    try:
        csv_text = export_table_csv(table_name)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{table_name}.csv"'},
    )


if (FRONTEND_DIST / "assets").is_dir():
    app.mount(
        "/assets",
        StaticFiles(directory=str(FRONTEND_DIST / "assets")),
        name="assets",
    )


@app.get("/{full_path:path}")
def serve_spa(full_path: str) -> Response:
    """Serve the built React SPA or return a helpful message if not yet built."""
    if full_path == "api" or full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API endpoint not found")

    if FRONTEND_DIST.is_dir():
        candidate = (FRONTEND_DIST / full_path).resolve()
        if (
            full_path
            and candidate.is_file()
            and str(candidate).startswith(str(FRONTEND_DIST.resolve()))
        ):
            return FileResponse(candidate)
        index_file = FRONTEND_DIST / "index.html"
        if index_file.is_file():
            return FileResponse(index_file)

    return JSONResponse(
        {
            "status": "api-only",
            "message": "Frontend not built yet. Run `npm run build` in frontend/.",
        }
    )
