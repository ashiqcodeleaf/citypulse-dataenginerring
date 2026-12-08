# 07 — Scoring Formulas, Interactive Modes & Data Processing Logic

This guide explains **exact math, business rules, and processing flow** behind every score, chart, badge, and interactive mode in **CityPulse**.

---

## 1. End-to-End Data Processing Pipeline

```mermaid
flowchart TD
    A["1. Open-Meteo Raw JSON (hourly arrays per lat/lon)"] --> B["2. Python Batch Ingest (ingestion/weather.py)"]
    B -->|"Filter time <= now_utc + Deduplicate on time"| C["3. Bronze Parquet (city=.../date=.../data.parquet)"]
    C -->|"dbt Source: read_parquet(..., hive_partitioning=true)"| D["4. Silver Staging View (stg_weather_air_quality)"]
    D -->|"MD5 observation_id + QUALIFY ROW_NUMBER = 1"| E["5. Silver Enriched View (int_hourly_aqi_enriched)"]
    E -->|"Window Functions: 24h/7d Avg, STDDEV_SAMP, LAG, Z-Score"| F["6. Gold Star Schema (dim_city, dim_date, fct_hourly_air_quality, mart_city_daily_summary)"]
    F -->|"25 dbt Data Tests Pass"| G["7. FastAPI Read-Only Layer (api/warehouse.py)"]
    G -->|"JSON (/api/hourly, /api/daily) + CSV Export"| H["8. React UI Aggregations (KPIs, Map, Scatter, Heatmap, Radar)"]
```

---

## 2. Every Score & Metric Explained (Exact Formulas)

### A. US EPA AQI Category Band (`aqi_category`)
Computed in [`dbt/models/intermediate/int_hourly_aqi_enriched.sql`](../dbt/models/intermediate/int_hourly_aqi_enriched.sql) and mirrored in [`frontend/src/lib/epa.ts`](../frontend/src/lib/epa.ts):

| US AQI Range | EPA Category | UI Color | Health Meaning |
|---|---|---|---|
| `0 – 50` | **Good** | Green (`#22C55E`) | Minimal health impact |
| `51 – 100` | **Moderate** | Yellow (`#EAB308`) | Acceptable; slight risk for sensitive groups |
| `101 – 150` | **Unhealthy for Sensitive Groups** | Orange (`#F97316`) | Sensitive groups may feel respiratory effects |
| `151 – 200` | **Unhealthy** | Red (`#EF4444`) | General public begins experiencing effects (`unhealthy_hours` threshold) |
| `201 – 300` | **Very Unhealthy** | Purple (`#A855F7`) | Health alert; serious risk for everyone |
| `301+` | **Hazardous** | Maroon (`#991B1B`) | Emergency air quality warning |

---

### B. Rolling Baselines (`rolling_24h_avg_aqi` & `rolling_7d_avg_aqi`)
Raw hourly AQI fluctuates sharply between rush hours and afternoons. Moving averages reveal the true trend:
- **24-Hour Rolling Average:**
  $$\text{rolling\_24h\_avg\_aqi}_t = \frac{1}{|W_{24}|} \sum_{i \in W_{24}} \text{us\_aqi}_i \quad \text{where } W_{24} = [t-23, t]$$
  SQL: `ROUND(AVG(us_aqi) OVER (PARTITION BY city_id ORDER BY observed_at_utc ROWS BETWEEN 23 PRECEDING AND CURRENT ROW), 2)`
- **7-Day Rolling Average (168 hours):**
  $$\text{rolling\_7d\_avg\_aqi}_t = \frac{1}{|W_{168}|} \sum_{i \in W_{168}} \text{us\_aqi}_i \quad \text{where } W_{168} = [t-167, t]$$
  SQL: `ROUND(AVG(us_aqi) OVER (PARTITION BY city_id ORDER BY observed_at_utc ROWS BETWEEN 167 PRECEDING AND CURRENT ROW), 2)`

---

### C. Rolling Z-Score & Anomaly Flag (`aqi_z_score` & `is_aqi_anomaly`)
**Why not use a fixed threshold like `us_aqi > 200` for anomalies?**
Because Delhi sits near `213` every day, whereas Bengaluru averages `65`. A jump to `120` in Bengaluru is abnormal for Bengaluru, while `210` in Delhi is just an ordinary winter morning.

Using a **per-city rolling 7-day Z-score** measures how many standard deviations ($\sigma$) an hour is above that city's own recent baseline:

$$\text{aqi\_z\_score}_t = \frac{\text{us\_aqi}_t - \text{rolling\_7d\_avg\_aqi}_t}{\text{rolling\_7d\_std\_aqi}_t}$$

- `rolling_7d_std_aqi` is computed with `STDDEV_SAMP(us_aqi)` over `ROWS BETWEEN 167 PRECEDING AND CURRENT ROW`.
- Guard clause: if `rolling_7d_std_aqi IS NULL OR rolling_7d_std_aqi = 0` (the very first hour of a city), `aqi_z_score` defaults to `0.0`.
- **Anomaly Flag (`is_aqi_anomaly`):** Set to `TRUE` when `rolling_7d_std_aqi > 0` and $\text{aqi\_z\_score}_t \ge 2.0$ (roughly the top ~2.3% extreme upper spikes relative to that city's own 7-day distribution).

---

### D. Hourly Momentum (`aqi_hourly_delta`)
Measures how rapidly air quality worsened or improved in the last 60 minutes:

$$\text{aqi\_hourly\_delta}_t = \text{us\_aqi}_t - \text{LAG}(\text{us\_aqi})_t$$

- Partitioned by `city_id` and ordered by `observed_at_utc`.
- The first hour of each city returns `NULL` (rendered as `—` in the UI).

---

### E. Daily Summary Metrics (`mart_city_daily_summary`)
Computed in [`dbt/models/marts/mart_city_daily_summary.sql`](../dbt/models/marts/mart_city_daily_summary.sql) at `(city_id, observed_date)` grain:
- `avg_aqi`, `max_aqi`, `min_aqi`, `avg_pm2_5`, `max_pm2_5`, `avg_pm10`, `avg_temp_c`, `avg_humidity_pct`, `avg_wind_speed_kmh`
- `unhealthy_hours`: `SUM(CASE WHEN us_aqi > 150 THEN 1 ELSE 0 END)`
- `anomaly_hours`: `SUM(CASE WHEN is_aqi_anomaly THEN 1 ELSE 0 END)`
- `daily_aqi_rank`: `DENSE_RANK() OVER (PARTITION BY observed_date ORDER BY AVG(us_aqi) DESC)` (`1` = most polluted city on that date; `DENSE_RANK` prevents skipped rank numbers on ties).

---

### F. Pearson Correlation Coefficient ($r$)
Computed dynamically in [`frontend/src/lib/epa.ts`](../frontend/src/lib/epa.ts) on the **Weather & Diurnal** view across whichever cities and dates are currently filtered:

$$r = \frac{\sum_{i=1}^{n} (x_i - \bar{x})(y_i - \bar{y})}{\sqrt{\sum_{i=1}^{n} (x_i - \bar{x})^2 \sum_{i=1}^{n} (y_i - \bar{y})^2}}$$

- **$r \in [-1, +1]$:**
  - $r < 0$ (e.g., Wind Speed vs. US AQI): higher wind disperses particulate matter, lowering AQI.
  - $r > 0$: variables rise together (e.g., high stagnant humidity trapping pollutants).
  - $r \approx 0$: weak linear relationship.

---

### G. Diurnal Cycle Matrix (`City × UTC Hour`)
In [`frontend/src/components/DiurnalHeatmap.tsx`](../frontend/src/components/DiurnalHeatmap.tsx), filtered hourly rows are grouped by `(city_name, observed_hour_utc)` (`00` to `23` UTC) and averaged:

$$\text{Cell}(c, h) = \frac{1}{|S_{c,h}|} \sum_{r \in S_{c,h}} r.\text{us\_aqi}$$

Each cell is colored by its official EPA severity band, making nighttime atmospheric inversions and morning traffic peaks (`IST = UTC + 05:30`) immediately visible.

---

## 3. Dashboard Interactive Modes & Controls

| Control / Mode | Where | Exact Behavior |
|---|---|---|
| **City Filter Pills** | Sticky Top Bar | Toggles individual cities (`Bengaluru`, `Chennai`, `Delhi`, `Kolkata`, `Mumbai`) or resets via `All`. Instantly recomputes all 5 KPIs, charts, Pearson `r`, heatmap, and tables in-memory. |
| **Date Window (`YYYY-MM-DD → YYYY-MM-DD`)** | Sticky Top Bar | Filters both `hourly` (`observed_date`) and `daily` datasets inclusively between start and end UTC dates. |
| **`24h Rolling` Toggle** | Sticky Top Bar | Overlays dotted 24-hour moving-average lines (`rolling_24h_avg_aqi`) on top of hourly AQI lines in the Overview chart. |
| **`Z ≥ 2.0 Spikes` Toggle** | Sticky Top Bar | Renders red diamond markers directly on hourly trajectory points where `is_aqi_anomaly === true`. |
| **View Tabs (`?tab=...`)** | Left Nav Rail / URL | Switches cleanly between `overview`, `weather`, `anomalies`, and `warehouse` (deep-linkable via `?tab=overview`, `?tab=weather`, `?tab=anomalies`, `?tab=warehouse`). |
| **Weather & Pollutant Selectors** | Weather & Diurnal Tab | Swaps X-axis (`wind_speed_kmh`, `relative_humidity_pct`, `temperature_c`) vs Y-axis (`us_aqi`, `pm2_5_ugm3`) and live-recalculates Pearson `r`. |
| **Explorer Table Switcher & CSV Export** | Lineage & Warehouse Tab | Switches between `gold.mart_city_daily_summary` and `gold.fct_hourly_air_quality`, supports text search, and downloads the full Gold table via `/api/export/{table_name}`. |

---

## 4. Streaming Validation & Dead-Letter Logic (`streaming/`)

Every real-time event passes through [`SensorEvent`](../streaming/schema.py) (Pydantic v2) before touching Parquet storage:
- **Normalized key:** `city_id` stripped & lowercased (rejects blank strings).
- **Timestamp check:** `observed_at_utc` must parse as ISO-8601 datetime.
- **Physical sensor bounds:**
  - `temperature_c`: `[-50.0, 65.0]` °C
  - `relative_humidity_pct`: `[0, 100]` %
  - `wind_speed_kmh`: `>= 0.0` km/h
  - `pm2_5_ugm3`, `pm10_ugm3`: `>= 0.0` µg/m³
  - `us_aqi`: `[0, 1000]`
- **Routing (`streaming/consumer.py`):**
  - **Valid events** → flushed as Hive-partitioned Parquet under `data/bronze_stream/city=<city>/date=<YYYY-MM-DD>/batch_<ts>.parquet`.
  - **Malformed JSON or out-of-range fields** → appended to `data/dead_letter/invalid_events.jsonl` with `failed_at_utc`, `error`, and `raw_payload`, ensuring the stream never crashes on dirty data.
