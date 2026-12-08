# 02 — Data Pipeline Deep Dive (Bronze, Silver, Gold & Streaming)

This guide explains every transformation stage in plain English, along with the exact SQL/Python engineering concepts behind it.

---

## 1. The Medallion Architecture (Bronze → Silver → Gold)

Think of data like raw crude oil turning into jet fuel:
- **Bronze (Raw Zone):** Untouched, faithful history from the source, stored cheaply in Parquet (`data/bronze/`). If downstream logic changes, you can always re-process Bronze without hitting the API again.
- **Silver (Cleaned & Enriched Zone):** Typed columns, standardized UTC timestamps, deduplication, surrogate keys, and rolling statistical features (`dbt` views in schema `silver`).
- **Gold (Business / Serving Zone):** Clean **Star Schema** tables (`dim_city`, `dim_date`, `fct_hourly_air_quality`, `mart_city_daily_summary`) materialized in DuckDB schema `gold` for instant dashboard and API queries.

---

## 2. Stage 1 — Bronze Ingestion (`ingestion/weather.py`)

### Key Concepts Implemented
1. **HTTP Retries with Exponential Backoff:** Public APIs occasionally return HTTP `429` (rate limit) or `5xx`. Using `requests.Session` + `urllib3.Retry(total=3, backoff_factor=1)` automatically waits and retries instead of failing the whole job.
2. **Data Contract & Future-Hour Filtering:** Open-Meteo returns forecast hours alongside past hours. `validate_and_prepare()` checks required columns exist, converts `time` to UTC, filters `time <= now_utc` (so forecasts never pollute historical KPIs), and deduplicates on `time`.
3. **Hive-Style Partitioning (`city=<city>/date=<YYYY-MM-DD>/data.parquet`):**
   - Notice we store `city` and `date` in the **folder names** and drop them from the Parquet file body.
   - **Why?** When DuckDB reads `read_parquet(..., hive_partitioning=true)`, it infers `city` and `date` directly from the folders. Dropping them from the file avoids duplicate-column conflicts and enables **partition pruning** (reading only `city=delhi` skips 80% of files).
4. **Idempotency:** Running `python ingestion/weather.py --days 14` once or ten times always produces **1,785 rows** and **0 duplicates** (`357` rows per city across 5 cities), because each `(city, date)` partition overwrites `data.parquet`.

---

## 3. Stage 2 — Silver Layer (`dbt` Views & Seed)

### A. Static Seed (`dbt/seeds/cities_metadata.csv`)
Loads reference attributes for each city (`city_id`, `city_name`, `state`, `region`, `latitude`, `longitude`, `population_millions`, `climate_zone`) into `silver.cities_metadata`.

### B. Staging View (`dbt/models/staging/stg_weather_air_quality.sql`)
- **Deterministic Surrogate Key:** `md5(lower(trim(city)) || '|' || strftime(time at time zone 'UTC', '%Y-%m-%dT%H:%M:%SZ'))` creates a repeatable unique `observation_id`.
- **Standardized Units & UTC:** Casts all timestamps to UTC and renames fields clearly (`temperature_c`, `relative_humidity_pct`, `wind_speed_kmh`, `pm2_5_ugm3`, `pm10_ugm3`, `us_aqi`).
- **Defensive Deduplication:** `QUALIFY ROW_NUMBER() OVER (PARTITION BY lower(trim(city)), time ORDER BY _ingested_at DESC) = 1` guarantees uniqueness even if upstream files overlap.

### C. Intermediate Enrichment (`dbt/models/intermediate/int_hourly_aqi_enriched.sql`)
Uses **SQL Window Functions** partitioned by `city_id` and ordered by `observed_at_utc`:
- `rolling_24h_avg_aqi`: `AVG(us_aqi) OVER (... ROWS BETWEEN 23 PRECEDING AND CURRENT ROW)`
- `rolling_7d_avg_aqi` & `rolling_7d_std_aqi`: 168-hour (`167 PRECEDING AND CURRENT ROW`) moving mean and sample standard deviation (`STDDEV_SAMP`).
- `aqi_hourly_delta`: `us_aqi - LAG(us_aqi)` measures hour-over-hour spikes or drops.
- **Z-Score Anomaly Detection:**
  $$\text{Z-Score} = \frac{\text{us\_aqi} - \text{rolling\_7d\_avg\_aqi}}{\text{rolling\_7d\_std\_aqi}}$$
  When `rolling_7d_std_aqi > 0` and $\text{Z-Score} \ge 2.0$, `is_aqi_anomaly` is flagged `TRUE` (statistically unusual pollution spike relative to that city's own recent 7-day baseline).
- **EPA Category Classification:** Maps `us_aqi` into official US EPA bands (`Good`, `Moderate`, `Unhealthy for Sensitive Groups`, `Unhealthy`, `Very Unhealthy`, `Hazardous`).

---

## 4. Stage 2 — Gold Star Schema (`dbt` Materialized Tables)

A **Star Schema** separates measurable events (**Fact tables**) from descriptive context (**Dimension tables**). This avoids repeating city names, coordinates, and calendar metadata on every hourly row.

```mermaid
erDiagram
    DIM_CITY {
        varchar city_id PK
        varchar city_name
        varchar state
        varchar region
        double latitude
        double longitude
        double population_millions
        varchar climate_zone
    }

    DIM_DATE {
        date date_key PK
        int year
        int month
        varchar month_name
        int day_of_week
        varchar day_name
        boolean is_weekend
    }

    FCT_HOURLY_AIR_QUALITY {
        varchar observation_id PK
        varchar city_id FK
        date observed_date FK
        timestamp observed_at_utc
        int observed_hour_utc
        double temperature_c
        int relative_humidity_pct
        double wind_speed_kmh
        double pm2_5_ugm3
        double pm10_ugm3
        int us_aqi
        varchar aqi_category
        double rolling_24h_avg_aqi
        double rolling_7d_avg_aqi
        int aqi_hourly_delta
        double aqi_z_score
        boolean is_aqi_anomaly
    }

    MART_CITY_DAILY_SUMMARY {
        varchar city_id FK
        date observed_date FK
        varchar city_name
        varchar region
        int hours_observed
        double avg_aqi
        int max_aqi
        int min_aqi
        double avg_pm2_5
        int unhealthy_hours
        int anomaly_hours
        int daily_aqi_rank
    }

    DIM_CITY ||--o{ FCT_HOURLY_AIR_QUALITY : "monitors"
    DIM_DATE ||--o{ FCT_HOURLY_AIR_QUALITY : "recorded on"
    DIM_CITY ||--o{ MART_CITY_DAILY_SUMMARY : "summarizes"
    DIM_DATE ||--o{ MART_CITY_DAILY_SUMMARY : "aggregates"
```

### Automated Data Quality Gates (25 dbt Tests)
Every `dbt build` runs **25 data tests** before considering the warehouse healthy:
- **Primary Key Uniqueness & Presence:** `unique` + `not_null` on `observation_id`, `dim_city.city_id`, `dim_date.date_key`.
- **Referential Integrity:** `relationships` checks ensuring every `fct_hourly_air_quality.city_id` exists in `dim_city` and every `observed_date` exists in `dim_date`.
- **Domain Constraints:** `accepted_values` on `aqi_category` (6 EPA categories) and `region` (`North`, `West`, `South`, `East`).
- **Custom Singular SQL Tests:**
  - `tests/assert_valid_metric_ranges.sql` fails if `us_aqi` is outside `[0, 1000]`, `relative_humidity_pct` outside `[0, 100]`, `pm2_5_ugm3 < 0`, or `temperature_c` outside `[-50, 65]`.
  - `tests/assert_unique_city_daily_summary.sql` fails if any `(city_id, observed_date)` grain duplicates exist in `mart_city_daily_summary`.

---

## 5. Stage 6 — Real-Time Streaming & Dead-Letter Queue (`streaming/`)

In production, sensors don't wait 6 hours for a batch job—they push events continuously.

```mermaid
sequenceDiagram
    participant P as "Producer (streaming/producer.py)"
    participant R as "Redpanda Broker (Topic: citypulse.air_quality.raw)"
    participant C as "Consumer (streaming/consumer.py)"
    participant V as "Bronze Stream Parquet (data/bronze_stream/)"
    participant D as "Dead-Letter JSONL (data/dead_letter/)"

    P->>P: Validate SensorEvent (Pydantic)
    P->>R: Publish JSON keyed by city_id (acks=all)
    R->>C: Deliver micro-batch of messages
    loop For each raw JSON message
        C->>C: SensorEvent.model_validate_json(raw)
        alt Valid Event
            C->>V: Flush Hive-partitioned batch_*.parquet
        else Malformed JSON or Out-of-Bounds Field
            C->>D: Append raw payload + error + timestamp
        end
    end
    C->>R: Manual offset commit after batch flush
```

**Why this matters in interviews:**
- **Keyed Partitioning:** Keying Kafka messages by `city_id` guarantees all events for the same city land in the same Kafka partition in chronological order.
- **At-Least-Once Delivery:** `enable_auto_commit=False` commits offsets **only after** Parquet files and dead-letter records are safely written to disk.
- **Dead-Letter Queue (DLQ):** One bad sensor packet (`us_aqi: 1500`, `pm2_5_ugm3: -10.0`) never crashes the consumer—it is quarantined with its validation error for later inspection.
