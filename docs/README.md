# CityPulse Documentation & Interview Playbook

Welcome to the complete engineering guide for **CityPulse**—an end-to-end, 100% free Data Engineering and Analytics platform tracking hourly weather and US Air Quality Index (AQI) telemetry across 5 Indian metro cities (`Delhi`, `Mumbai`, `Bengaluru`, `Chennai`, `Kolkata`).

Whether you are **learning Data Engineering from scratch** or **preparing for technical interviews**, read these guides in order:

| Order | Guide | What You Will Learn |
|---|---|---|
| 1 | [01 — Problem, Architecture & Tech Stack](01-problem-and-architecture.md) | What problem CityPulse solves, full architecture diagram, why every tool was chosen, and how data updates over time |
| 2 | [02 — Data Pipeline Deep Dive (Bronze, Silver, Gold & Streaming)](02-data-pipeline-deep-dive.md) | Idempotency, Hive partitioning, Star Schema, SQL window functions, Z-score anomaly detection, 25 dbt tests, and Kafka Dead-Letter Queues |
| 3 | [03 — Orchestration, Docker & CI/CD](03-orchestration-and-cicd.md) | Apache Airflow DAGs, Docker Compose, and GitHub Actions CI/CD pipelines |
| 4 | [04 — Step-by-Step Runbook](04-how-to-run.md) | Exact commands to run the dashboard, batch pipeline, dbt models, streaming demo, tests, and Docker stack |
| 5 | [05 — Data Engineering Interview Playbook](05-interview-prep.md) | 30-second & 2-minute pitches, 15+ real interview Q&As mapped to your code, cloud scaling blueprint, and whiteboard checklist |
| 6 | [06 — Resume & Recruiter Guide](06-resume-guide.md) | Plain-English summary and ready-to-copy resume bullet points for Data Engineer, Analytics Engineer, and Data Analyst roles |
| 7 | [07 — Scoring Formulas, Interactive Modes & Data Processing Logic](07-scoring-and-processing-logic.md) | Exact formulas for EPA bands, rolling averages, Z-scores, Pearson `r`, diurnal matrix, interactive dashboard modes, and DLQ validation rules |
| 8 | [08 — Project Structure, Data Sources & Database Storage](08-project-structure-and-storage.md) | What each folder contains, exact Open-Meteo API sources, Parquet data lake layout, and DuckDB Silver/Gold warehouse schema |
