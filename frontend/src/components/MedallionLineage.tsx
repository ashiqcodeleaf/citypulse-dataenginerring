import { ArrowRight, Database, FileCode2, Globe, Layers, MonitorCheck } from "lucide-react";

const STAGES = [
  {
    step: "01",
    title: "Public APIs & Stream",
    icon: Globe,
    accent: "text-sky-400 border-sky-500/30 bg-sky-500/10",
    description:
      "Hourly Open-Meteo weather + air quality REST endpoints across 5 Indian metros, plus Kafka/Redpanda producer.",
    artifacts: ["ingestion/weather.py", "streaming/producer.py"],
  },
  {
    step: "02",
    title: "Bronze Parquet Lake",
    icon: Layers,
    accent: "text-amber-400 border-amber-500/30 bg-amber-500/10",
    description:
      "Idempotent Hive-partitioned Parquet files with Pydantic contract validation and Dead-Letter JSONL routing.",
    artifacts: ["city=.../date=.../data.parquet", "data/dead_letter/"],
  },
  {
    step: "03",
    title: "Silver dbt Views",
    icon: FileCode2,
    accent: "text-cyan-400 border-cyan-500/30 bg-cyan-500/10",
    description:
      "Deterministic MD5 keys, QUALIFY deduplication, EPA bands, 24h/7d rolling baselines, and Z ≥ 2.0 spike flags.",
    artifacts: ["stg_weather_air_quality", "int_hourly_aqi_enriched"],
  },
  {
    step: "04",
    title: "Gold Star Schema",
    icon: Database,
    accent: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10",
    description:
      "Materialized DuckDB warehouse tables validated on every build by 25 schema and singular SQL quality tests.",
    artifacts: ["fct_hourly_air_quality", "mart_city_daily_summary"],
  },
  {
    step: "05",
    title: "FastAPI + React UI",
    icon: MonitorCheck,
    accent: "text-violet-400 border-violet-500/30 bg-violet-500/10",
    description:
      "Read-only DuckDB REST endpoints serving this TypeScript + Tailwind telemetry dashboard and CSV exports.",
    artifacts: ["api/main.py", "frontend/src/App.tsx"],
  },
];

export function MedallionLineage() {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-5">
      {STAGES.map((stage, idx) => {
        const Icon = stage.icon;
        return (
          <div key={stage.step} className="relative flex items-stretch">
            <div className="flex w-full flex-col justify-between rounded-xl border border-zinc-800/80 bg-[#11151E] p-4 transition-colors hover:border-cyan-500/40">
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${stage.accent}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    STAGE {stage.step}
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-zinc-100">{stage.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                  {stage.description}
                </p>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5 border-t border-zinc-800/70 pt-2.5">
                {stage.artifacts.map((art) => (
                  <code
                    key={art}
                    className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300 ring-1 ring-zinc-800"
                  >
                    {art}
                  </code>
                ))}
              </div>
            </div>

            {idx < STAGES.length - 1 && (
              <div className="hidden items-center justify-center px-1 text-zinc-600 lg:flex">
                <ArrowRight className="h-4 w-4 shrink-0" />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
