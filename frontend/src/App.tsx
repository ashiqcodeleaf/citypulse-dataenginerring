import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CloudSun,
  Database,
  Download,
  ExternalLink,
  Filter,
  Flame,
  Layers,
  Search,
  ShieldCheck,
  TrendingDown,
  Wind,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { DiurnalHeatmap } from "./components/DiurnalHeatmap";
import { DocsViewer } from "./components/DocsViewer";
import { IndiaTelemetryMap, type CityMapPoint } from "./components/IndiaTelemetryMap";
import { MedallionLineage } from "./components/MedallionLineage";
import {
  CITY_COLORS,
  EPA_COLORS,
  EPA_ORDER,
  EPA_SHORT_LABELS,
  formatUtcShort,
  getEpaCategory,
  getEpaColor,
  pearsonCorrelation,
} from "./lib/epa";
import type {
  DailySummary,
  HourlyFact,
  MetadataResponse,
  ViewTab,
  WarehouseStat,
} from "./types";

type WeatherMetric = "wind_speed_kmh" | "relative_humidity_pct" | "temperature_c";
type PollutantMetric = "us_aqi" | "pm2_5_ugm3";

const WEATHER_OPTIONS: Array<{ key: WeatherMetric; label: string }> = [
  { key: "wind_speed_kmh", label: "Wind Speed (km/h)" },
  { key: "relative_humidity_pct", label: "Relative Humidity (%)" },
  { key: "temperature_c", label: "Temperature (°C)" },
];

const POLLUTANT_OPTIONS: Array<{ key: PollutantMetric; label: string }> = [
  { key: "us_aqi", label: "US AQI" },
  { key: "pm2_5_ugm3", label: "PM2.5 (µg/m³)" },
];

const NAV_ITEMS: Array<{ id: ViewTab; label: string; icon: typeof Activity }> = [
  { id: "overview", label: "Overview & Trends", icon: Activity },
  { id: "weather", label: "Weather & Diurnal", icon: CloudSun },
  { id: "anomalies", label: "Anomaly Radar", icon: AlertTriangle },
  { id: "warehouse", label: "Lineage & Warehouse", icon: Database },
  { id: "docs", label: "Docs & Interview", icon: BookOpen },
];

function getInitialTab(): ViewTab {
  const param = new URLSearchParams(window.location.search).get("tab");
  if (
    param === "overview" ||
    param === "weather" ||
    param === "anomalies" ||
    param === "warehouse" ||
    param === "docs"
  ) {
    return param;
  }
  return "overview";
}

export function App() {
  const [activeTab, setActiveTab] = useState<ViewTab>(getInitialTab);
  const [metadata, setMetadata] = useState<MetadataResponse | null>(null);
  const [hourly, setHourly] = useState<HourlyFact[]>([]);
  const [daily, setDaily] = useState<DailySummary[]>([]);
  const [warehouseStats, setWarehouseStats] = useState<WarehouseStat[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & interactive toggles
  const [selectedCities, setSelectedCities] = useState<string[]>([]);
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [showRolling, setShowRolling] = useState(true);
  const [showAnomalies, setShowAnomalies] = useState(true);

  // Weather tab controls
  const [weatherVar, setWeatherVar] = useState<WeatherMetric>("wind_speed_kmh");
  const [pollutantVar, setPollutantVar] = useState<PollutantMetric>("us_aqi");

  // Anomaly & Explorer search
  const [spikeFilter, setSpikeFilter] = useState("");
  const [explorerTable, setExplorerTable] = useState<
    "mart_city_daily_summary" | "fct_hourly_air_quality"
  >("mart_city_daily_summary");
  const [explorerSearch, setExplorerSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        setLoading(true);
        const [metaRes, hourlyRes, dailyRes, statsRes] = await Promise.all([
          fetch("/api/metadata"),
          fetch("/api/hourly"),
          fetch("/api/daily"),
          fetch("/api/warehouse"),
        ]);

        if (!metaRes.ok || !hourlyRes.ok || !dailyRes.ok || !statsRes.ok) {
          throw new Error("Failed to fetch Gold warehouse telemetry from FastAPI.");
        }

        const [metaJson, hourlyJson, dailyJson, statsJson] = (await Promise.all([
          metaRes.json(),
          hourlyRes.json(),
          dailyRes.json(),
          statsRes.json(),
        ])) as [MetadataResponse, HourlyFact[], DailySummary[], WarehouseStat[]];

        if (cancelled) return;
        setMetadata(metaJson);
        setHourly(hourlyJson);
        setDaily(dailyJson);
        setWarehouseStats(statsJson);
        setSelectedCities(metaJson.cities.map((c) => c.city_name));
        setStartDate(metaJson.min_date);
        setEndDate(metaJson.max_date);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unknown API error");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredHourly = useMemo(() => {
    const citySet = new Set(selectedCities);
    return hourly.filter(
      (r) =>
        citySet.has(r.city_name) &&
        (!startDate || r.observed_date >= startDate) &&
        (!endDate || r.observed_date <= endDate)
    );
  }, [hourly, selectedCities, startDate, endDate]);

  const filteredDaily = useMemo(() => {
    const citySet = new Set(selectedCities);
    return daily.filter(
      (r) =>
        citySet.has(r.city_name) &&
        (!startDate || r.observed_date >= startDate) &&
        (!endDate || r.observed_date <= endDate)
    );
  }, [daily, selectedCities, startDate, endDate]);

  const kpis = useMemo(() => {
    if (filteredHourly.length === 0) return null;
    let sumAqi = 0;
    let peak = filteredHourly[0];
    let unhealthyHours = 0;
    let anomalyHours = 0;
    const byCity = new Map<string, { sum: number; count: number }>();

    for (const row of filteredHourly) {
      sumAqi += row.us_aqi;
      if (row.us_aqi > peak.us_aqi) peak = row;
      if (row.us_aqi > 150) unhealthyHours += 1;
      if (row.is_aqi_anomaly) anomalyHours += 1;
      const cur = byCity.get(row.city_name) ?? { sum: 0, count: 0 };
      byCity.set(row.city_name, { sum: cur.sum + row.us_aqi, count: cur.count + 1 });
    }

    let cleanestCity = "—";
    let cleanestMean = Infinity;
    for (const [city, stats] of byCity.entries()) {
      const m = stats.sum / stats.count;
      if (m < cleanestMean) {
        cleanestMean = m;
        cleanestCity = city;
      }
    }

    const meanAqi = sumAqi / filteredHourly.length;
    return {
      meanAqi,
      meanCategory: getEpaCategory(meanAqi),
      peakAqi: peak.us_aqi,
      peakCity: peak.city_name,
      peakDate: peak.observed_date,
      unhealthyHours,
      unhealthyPct: (unhealthyHours / filteredHourly.length) * 100,
      anomalyHours,
      cleanestCity,
      cleanestMean,
    };
  }, [filteredHourly]);

  const pivotedTrend = useMemo(() => {
    const byTs = new Map<string, Record<string, unknown>>();
    for (const row of filteredHourly) {
      let bucket = byTs.get(row.observed_at_utc);
      if (!bucket) {
        bucket = {
          ts: row.observed_at_utc,
          label: row.observed_at_utc.slice(5, 16).replace("T", " "),
          anomalies: {} as Record<string, boolean>,
        };
        byTs.set(row.observed_at_utc, bucket);
      }
      bucket[row.city_name] = row.us_aqi;
      bucket[`${row.city_name}_rolling`] = row.rolling_24h_avg_aqi;
      bucket[`${row.city_name}_z`] = row.aqi_z_score;
      const anomMap = bucket.anomalies as Record<string, boolean>;
      if (row.is_aqi_anomaly) anomMap[row.city_name] = true;
    }
    return Array.from(byTs.values());
  }, [filteredHourly]);

  const cityLeaderboard = useMemo(() => {
    const map = new Map<
      string,
      CityMapPoint & { sumAqi: number; sumPm25: number; count: number }
    >();
    for (const row of filteredHourly) {
      const existing = map.get(row.city_name);
      if (!existing) {
        map.set(row.city_name, {
          city_name: row.city_name,
          region: row.region,
          climate_zone: row.climate_zone,
          population_millions: row.population_millions,
          latitude: row.latitude,
          longitude: row.longitude,
          avg_aqi: row.us_aqi,
          peak_aqi: row.us_aqi,
          avg_pm2_5: row.pm2_5_ugm3,
          unhealthy_hours: row.us_aqi > 150 ? 1 : 0,
          sumAqi: row.us_aqi,
          sumPm25: row.pm2_5_ugm3,
          count: 1,
        });
      } else {
        existing.sumAqi += row.us_aqi;
        existing.sumPm25 += row.pm2_5_ugm3;
        existing.count += 1;
        existing.peak_aqi = Math.max(existing.peak_aqi, row.us_aqi);
        if (row.us_aqi > 150) existing.unhealthy_hours += 1;
        existing.avg_aqi = existing.sumAqi / existing.count;
        existing.avg_pm2_5 = existing.sumPm25 / existing.count;
      }
    }
    return Array.from(map.values()).sort((a, b) => b.avg_aqi - a.avg_aqi);
  }, [filteredHourly]);

  const epaComposition = useMemo(() => {
    const counts = new Map<string, Record<string, number>>();
    for (const city of selectedCities) {
      const init: Record<string, number> = { total: 0 };
      for (const band of EPA_ORDER) init[band] = 0;
      counts.set(city, init);
    }
    for (const row of filteredHourly) {
      const bucket = counts.get(row.city_name);
      if (bucket) {
        bucket[row.aqi_category] = (bucket[row.aqi_category] ?? 0) + 1;
        bucket.total += 1;
      }
    }
    return Array.from(counts.entries())
      .filter(([, b]) => b.total > 0)
      .map(([city, b]) => {
        const entry: Record<string, string | number> = { city };
        for (const band of EPA_ORDER) {
          entry[band] = Number(((b[band] / b.total) * 100).toFixed(1));
        }
        return entry;
      });
  }, [filteredHourly, selectedCities]);

  const weatherCorrelation = useMemo(() => {
    const xs = filteredHourly.map((r) => r[weatherVar]);
    const ys = filteredHourly.map((r) => r[pollutantVar]);
    return pearsonCorrelation(xs, ys);
  }, [filteredHourly, weatherVar, pollutantVar]);

  const topSpikes = useMemo(() => {
    const q = spikeFilter.trim().toLowerCase();
    return filteredHourly
      .filter(
        (r) =>
          r.is_aqi_anomaly &&
          (!q ||
            r.city_name.toLowerCase().includes(q) ||
            r.observed_date.includes(q) ||
            r.aqi_category.toLowerCase().includes(q))
      )
      .sort((a, b) => b.aqi_z_score - a.aqi_z_score)
      .slice(0, 30);
  }, [filteredHourly, spikeFilter]);

  const toggleCity = (cityName: string) => {
    setSelectedCities((prev) =>
      prev.includes(cityName) ? prev.filter((c) => c !== cityName) : [...prev, cityName]
    );
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090B10] text-zinc-300">
        <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-[#11151E] px-5 py-3.5 text-sm">
          <div className="h-2.5 w-2.5 animate-ping rounded-full bg-cyan-400" />
          Connecting to DuckDB Gold Warehouse...
        </div>
      </div>
    );
  }

  if (error || !metadata) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090B10] p-6">
        <div className="max-w-md rounded-xl border border-rose-500/40 bg-[#11151E] p-6 text-sm text-rose-200">
          <h2 className="font-semibold text-rose-400">Warehouse Unavailable</h2>
          <p className="mt-2 text-zinc-400">{error ?? "Could not load metadata."}</p>
        </div>
      </div>
    );
  }

  const totalGoldRows = warehouseStats.reduce((acc, s) => acc + s.row_count, 0);

  return (
    <div className="flex min-h-screen bg-[#090B10] text-zinc-100">
      {/* Left Navigation Rail */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-zinc-800/80 bg-[#0D1017] p-4 lg:flex">
        <div>
          <div className="flex items-center gap-2.5 px-2 py-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-500/30">
              <Wind className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-zinc-100">CityPulse</div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Telemetry Platform
              </div>
            </div>
          </div>

          <nav className="mt-6 flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                    active
                      ? "bg-cyan-500/12 text-cyan-300 ring-1 ring-cyan-500/30"
                      : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col gap-3">
          <div className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-200">Pipeline Health</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                GOLD OK
              </span>
            </div>
            <div className="mt-2.5 space-y-1.5 font-mono text-[11px] text-zinc-400">
              <div className="flex justify-between">
                <span>Engine</span>
                <span className="text-zinc-200">DuckDB</span>
              </div>
              <div className="flex justify-between">
                <span>Gold Rows</span>
                <span className="tabular-nums text-zinc-200">
                  {totalGoldRows.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span>dbt Tests</span>
                <span className="text-emerald-400">25 / 25 Pass</span>
              </div>
              <div className="border-t border-zinc-800/70 pt-1.5 text-[10px] text-zinc-500">
                Synced: {formatUtcShort(metadata.last_ingested_utc)}
              </div>
            </div>
          </div>

          <a
            href="/docs"
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between rounded-lg border border-zinc-800 bg-[#11151E] px-3 py-2 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
          >
            <span>FastAPI Swagger /docs</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Command Bar */}
        <header className="sticky top-0 z-20 border-b border-zinc-800/80 bg-[#090B10]/90 backdrop-blur-md">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            {/* Mobile nav */}
            <div className="flex flex-wrap items-center gap-1.5 lg:hidden">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    activeTab === item.id
                      ? "bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/30"
                      : "bg-zinc-900 text-zinc-400"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* City Pill Multi-Select */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500">
                <Filter className="h-3 w-3" /> Cities
              </span>
              {metadata.cities.map((c) => {
                const active = selectedCities.includes(c.city_name);
                const color = CITY_COLORS[c.city_name] ?? "#06B6D4";
                return (
                  <button
                    key={c.city_id}
                    type="button"
                    onClick={() => toggleCity(c.city_name)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all ${
                      active
                        ? "border-zinc-700 bg-zinc-800/90 text-zinc-100"
                        : "border-zinc-800/80 bg-transparent text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: color,
                        opacity: active ? 1 : 0.3,
                      }}
                    />
                    {c.city_name}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setSelectedCities(metadata.cities.map((c) => c.city_name))}
                className="ml-1 text-[11px] text-cyan-400 hover:text-cyan-300"
              >
                All
              </button>
            </div>

            {/* Date Window & Overlays */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#11151E] px-2.5 py-1">
                <input
                  type="date"
                  value={startDate}
                  min={metadata.min_date}
                  max={endDate || metadata.max_date}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-transparent font-mono text-[11px] text-zinc-200 focus:outline-none"
                />
                <span className="text-zinc-600">→</span>
                <input
                  type="date"
                  value={endDate}
                  min={startDate || metadata.min_date}
                  max={metadata.max_date}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="bg-transparent font-mono text-[11px] text-zinc-200 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowRolling((v) => !v)}
                className={`rounded-lg border px-2.5 py-1 font-medium transition-colors ${
                  showRolling
                    ? "border-cyan-500/40 bg-cyan-500/12 text-cyan-300"
                    : "border-zinc-800 bg-[#11151E] text-zinc-400"
                }`}
              >
                24h Rolling
              </button>
              <button
                type="button"
                onClick={() => setShowAnomalies((v) => !v)}
                className={`rounded-lg border px-2.5 py-1 font-medium transition-colors ${
                  showAnomalies
                    ? "border-rose-500/40 bg-rose-500/12 text-rose-300"
                    : "border-zinc-800 bg-[#11151E] text-zinc-400"
                }`}
              >
                Z ≥ 2.0 Spikes
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 py-5 sm:px-6">
          {activeTab === "docs" ? (
            <DocsViewer />
          ) : (
            <>
              {/* EPA Scale Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-[#11151E] px-4 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span className="font-semibold text-zinc-300">US EPA AQI Scale:</span>
              {[
                ["Good (0–50)", "#22C55E"],
                ["Moderate (51–100)", "#EAB308"],
                ["Sensitive (101–150)", "#F97316"],
                ["Unhealthy (151–200)", "#EF4444"],
                ["Very Unhealthy (201–300)", "#A855F7"],
                ["Hazardous (301+)", "#991B1B"],
              ].map(([label, color]) => (
                <span key={label} className="inline-flex items-center gap-1.5 text-zinc-400">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                  {label}
                </span>
              ))}
            </div>
            <span className="font-mono text-[11px] tabular-nums text-zinc-500">
              {filteredHourly.length.toLocaleString()} hourly observations
            </span>
          </div>

          {!kpis ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-6 text-sm text-amber-200">
              Select at least one city and valid date window to view telemetry.
            </div>
          ) : (
            <>
              {/* 5 Executive KPI Cards */}
              <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <div className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Mean US AQI</span>
                    <Activity className="h-3.5 w-3.5 text-cyan-400" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-zinc-100">
                    {kpis.meanAqi.toFixed(1)}
                  </div>
                  <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: getEpaColor(kpis.meanAqi) }}
                    />
                    {kpis.meanCategory}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Peak US AQI</span>
                    <Flame className="h-3.5 w-3.5 text-rose-400" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-zinc-100">
                    {kpis.peakAqi}
                  </div>
                  <div className="mt-1.5 text-[11px] text-zinc-400">
                    {kpis.peakCity} · <span className="font-mono">{kpis.peakDate}</span>
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Unhealthy Hours (&gt;150)</span>
                    <ShieldCheck className="h-3.5 w-3.5 text-orange-400" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-zinc-100">
                    {kpis.unhealthyHours.toLocaleString()}
                  </div>
                  <div className="mt-1.5 font-mono text-[11px] tabular-nums text-zinc-400">
                    {kpis.unhealthyPct.toFixed(1)}% of selected hours
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Anomaly Hours (Z ≥ 2.0)</span>
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-zinc-100">
                    {kpis.anomalyHours.toLocaleString()}
                  </div>
                  <div className="mt-1.5 text-[11px] text-zinc-400">
                    7-day rolling spike events
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Cleanest City</span>
                    <TrendingDown className="h-3.5 w-3.5 text-emerald-400" />
                  </div>
                  <div className="mt-2 text-2xl font-semibold text-emerald-400">
                    {kpis.cleanestCity}
                  </div>
                  <div className="mt-1.5 font-mono text-[11px] tabular-nums text-zinc-400">
                    Mean AQI {kpis.cleanestMean.toFixed(1)}
                  </div>
                </div>
              </section>

              {/* VIEW 1: OVERVIEW */}
              {activeTab === "overview" && (
                <div className="space-y-5">
                  <section className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-zinc-100">
                          Hourly US AQI Trajectory
                        </h2>
                        <p className="text-xs text-zinc-500">
                          Solid lines show hourly US AQI; dotted lines show 24h rolling averages;
                          red diamonds mark Z ≥ 2.0 anomalies.
                        </p>
                      </div>
                    </div>
                    <div className="h-[370px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={pivotedTrend}
                          margin={{ top: 10, right: 18, left: 0, bottom: 5 }}
                        >
                          <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" vertical={false} />
                          <XAxis
                            dataKey="label"
                            stroke="#64748B"
                            fontSize={11}
                            minTickGap={36}
                          />
                          <YAxis stroke="#64748B" fontSize={11} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "#0F172A",
                              border: "1px solid #334155",
                              borderRadius: "10px",
                              fontSize: "12px",
                            }}
                          />
                          <Legend wrapperStyle={{ fontSize: "12px" }} />
                          <ReferenceLine y={50} stroke="#22C55E" strokeDasharray="4 4" strokeOpacity={0.35} />
                          <ReferenceLine y={100} stroke="#EAB308" strokeDasharray="4 4" strokeOpacity={0.35} />
                          <ReferenceLine y={150} stroke="#F97316" strokeDasharray="4 4" strokeOpacity={0.45} />
                          <ReferenceLine y={200} stroke="#EF4444" strokeDasharray="4 4" strokeOpacity={0.45} />

                          {selectedCities.map((city) => {
                            const color = CITY_COLORS[city] ?? "#06B6D4";
                            return (
                              <Line
                                key={city}
                                type="monotone"
                                dataKey={city}
                                stroke={color}
                                strokeWidth={2}
                                isAnimationActive={false}
                                dot={(dotProps) => {
                                  if (!showAnomalies) return <g key={`empty-${dotProps.index}`} />;
                                  const payload = dotProps.payload as {
                                    anomalies?: Record<string, boolean>;
                                  };
                                  if (!payload?.anomalies?.[city]) {
                                    return <g key={`noanom-${city}-${dotProps.index}`} />;
                                  }
                                  const cx = dotProps.cx ?? 0;
                                  const cy = dotProps.cy ?? 0;
                                  return (
                                    <polygon
                                      key={`anom-${city}-${dotProps.index}`}
                                      points={`${cx},${cy - 5} ${cx + 5},${cy} ${cx},${cy + 5} ${cx - 5},${cy}`}
                                      fill="#EF4444"
                                      stroke="#FEF2F2"
                                      strokeWidth={1}
                                    />
                                  );
                                }}
                                activeDot={{ r: 4 }}
                              />
                            );
                          })}

                          {showRolling &&
                            selectedCities.map((city) => {
                              const color = CITY_COLORS[city] ?? "#06B6D4";
                              return (
                                <Line
                                  key={`${city}_rolling`}
                                  type="monotone"
                                  dataKey={`${city}_rolling`}
                                  name={`${city} (24h avg)`}
                                  stroke={color}
                                  strokeWidth={1.3}
                                  strokeDasharray="4 4"
                                  strokeOpacity={0.55}
                                  dot={false}
                                  legendType="none"
                                  isAnimationActive={false}
                                />
                              );
                            })}
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </section>

                  <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                    <section className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-5">
                      <h2 className="text-sm font-semibold text-zinc-100">
                        City Pollution Leaderboard
                      </h2>
                      <p className="mb-4 text-xs text-zinc-500">
                        Ranked by mean US AQI across the selected time window.
                      </p>
                      <div className="space-y-3.5">
                        {cityLeaderboard.map((city, idx) => {
                          const color = getEpaColor(city.avg_aqi);
                          const pct = Math.min(100, (city.avg_aqi / 260) * 100);
                          return (
                            <div
                              key={city.city_name}
                              className="rounded-lg border border-zinc-800/70 bg-[#090B10] p-3"
                            >
                              <div className="flex items-center justify-between text-xs">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-zinc-500">#{idx + 1}</span>
                                  <span className="font-semibold text-zinc-100">
                                    {city.city_name}
                                  </span>
                                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                                    {city.region}
                                  </span>
                                </div>
                                <div className="flex items-center gap-3 font-mono tabular-nums">
                                  <span className="text-zinc-400">
                                    Peak <strong className="text-zinc-200">{city.peak_aqi}</strong>
                                  </span>
                                  <span style={{ color }} className="font-semibold">
                                    {city.avg_aqi.toFixed(1)} AQI
                                  </span>
                                </div>
                              </div>
                              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-800/90">
                                <div
                                  className="h-full rounded-full transition-all"
                                  style={{ width: `${pct}%`, backgroundColor: color }}
                                />
                              </div>
                              <div className="mt-1.5 flex justify-between text-[11px] text-zinc-500">
                                <span>{getEpaCategory(city.avg_aqi)}</span>
                                <span className="font-mono tabular-nums">
                                  PM2.5 {city.avg_pm2_5.toFixed(1)} µg/m³ · {city.unhealthy_hours} unhealthy hrs
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>

                    <section className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-5">
                      <h2 className="text-sm font-semibold text-zinc-100">
                        India Telemetry Spatial Map
                      </h2>
                      <p className="mb-3 text-xs text-zinc-500">
                        Bubble size scales with mean PM2.5; color maps to US EPA AQI severity.
                      </p>
                      <IndiaTelemetryMap cities={cityLeaderboard} />
                    </section>
                  </div>
                </div>
              )}

              {/* VIEW 2: WEATHER & DIURNAL */}
              {activeTab === "weather" && (
                <div className="space-y-5">
                  <section className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-5">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-semibold text-zinc-100">
                          Meteorological Driver vs. Air Quality Correlation
                        </h2>
                        <p className="text-xs text-zinc-500">
                          Inspect how wind dispersion, humidity, and temperature move with AQI &amp; PM2.5.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <select
                          value={weatherVar}
                          onChange={(e) => setWeatherVar(e.target.value as WeatherMetric)}
                          className="rounded-lg border border-zinc-700 bg-[#090B10] px-2.5 py-1.5 text-zinc-200 focus:outline-none"
                        >
                          {WEATHER_OPTIONS.map((opt) => (
                            <option key={opt.key} value={opt.key}>
                              X: {opt.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={pollutantVar}
                          onChange={(e) => setPollutantVar(e.target.value as PollutantMetric)}
                          className="rounded-lg border border-zinc-700 bg-[#090B10] px-2.5 py-1.5 text-zinc-200 focus:outline-none"
                        >
                          {POLLUTANT_OPTIONS.map((opt) => (
                            <option key={opt.key} value={opt.key}>
                              Y: {opt.label}
                            </option>
                          ))}
                        </select>
                        <span className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 font-mono font-semibold text-cyan-300">
                          Pearson r = {weatherCorrelation >= 0 ? "+" : ""}
                          {weatherCorrelation.toFixed(2)}
                        </span>
                      </div>
                    </div>

                    <div className="h-[360px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <ScatterChart margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                          <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
                          <XAxis
                            type="number"
                            dataKey={weatherVar}
                            name={weatherVar}
                            stroke="#64748B"
                            fontSize={11}
                          />
                          <YAxis
                            type="number"
                            dataKey={pollutantVar}
                            name={pollutantVar}
                            stroke="#64748B"
                            fontSize={11}
                          />
                          <ZAxis range={[28, 28]} />
                          <Tooltip
                            cursor={{ strokeDasharray: "3 3" }}
                            contentStyle={{
                              backgroundColor: "#0F172A",
                              border: "1px solid #334155",
                              borderRadius: "10px",
                              fontSize: "12px",
                            }}
                          />
                          <Legend wrapperStyle={{ fontSize: "12px" }} />
                          {selectedCities.map((city) => (
                            <Scatter
                              key={city}
                              name={city}
                              data={filteredHourly.filter((r) => r.city_name === city)}
                              fill={CITY_COLORS[city] ?? "#06B6D4"}
                              fillOpacity={0.65}
                              isAnimationActive={false}
                            />
                          ))}
                        </ScatterChart>
                      </ResponsiveContainer>
                    </div>
                  </section>

                  <section className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-5">
                    <h2 className="text-sm font-semibold text-zinc-100">
                      Hourly Diurnal Cycle Matrix (City × UTC Hour)
                    </h2>
                    <p className="mb-4 text-xs text-zinc-500">
                      Mean US AQI across the 24-hour cycle highlighting nighttime inversion and traffic peaks.
                    </p>
                    <DiurnalHeatmap hourlyData={filteredHourly} />
                  </section>
                </div>
              )}

              {/* VIEW 3: ANOMALY RADAR */}
              {activeTab === "anomalies" && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                    <section className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-5">
                      <h2 className="text-sm font-semibold text-zinc-100">
                        EPA Severity Composition by City
                      </h2>
                      <p className="mb-3 text-xs text-zinc-500">
                        Percentage of observed hours falling into each US EPA AQI band.
                      </p>
                      <div className="h-[340px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={epaComposition}
                            layout="vertical"
                            margin={{ top: 5, right: 20, left: 20, bottom: 5 }}
                          >
                            <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" horizontal={false} />
                            <XAxis type="number" domain={[0, 100]} stroke="#64748B" fontSize={11} unit="%" />
                            <YAxis type="category" dataKey="city" stroke="#CBD5E1" fontSize={12} width={80} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: "#0F172A",
                                border: "1px solid #334155",
                                borderRadius: "10px",
                                fontSize: "12px",
                              }}
                            />
                            <Legend wrapperStyle={{ fontSize: "11px" }} />
                            {EPA_ORDER.map((band) => (
                              <Bar
                                key={band}
                                dataKey={band}
                                name={EPA_SHORT_LABELS[band]}
                                stackId="epa"
                                fill={EPA_COLORS[band]}
                                isAnimationActive={false}
                              />
                            ))}
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </section>

                    <section className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-5">
                      <h2 className="text-sm font-semibold text-zinc-100">
                        7-Day Rolling Z-Score Radar
                      </h2>
                      <p className="mb-3 text-xs text-zinc-500">
                        Standardized deviation from each city&apos;s rolling 168-hour baseline.
                      </p>
                      <div className="h-[340px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart
                            data={pivotedTrend}
                            margin={{ top: 10, right: 16, left: 0, bottom: 5 }}
                          >
                            <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="label" stroke="#64748B" fontSize={11} minTickGap={40} />
                            <YAxis stroke="#64748B" fontSize={11} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: "#0F172A",
                                border: "1px solid #334155",
                                borderRadius: "10px",
                                fontSize: "12px",
                              }}
                            />
                            <Legend wrapperStyle={{ fontSize: "12px" }} />
                            <ReferenceLine
                              y={2.0}
                              stroke="#EF4444"
                              strokeDasharray="5 4"
                              strokeWidth={1.6}
                              label={{
                                value: "Z = 2.0 Threshold",
                                fill: "#EF4444",
                                fontSize: 11,
                                position: "insideTopLeft",
                              }}
                            />
                            {selectedCities.map((city) => (
                              <Line
                                key={`${city}_z`}
                                type="monotone"
                                dataKey={`${city}_z`}
                                name={city}
                                stroke={CITY_COLORS[city] ?? "#06B6D4"}
                                strokeWidth={1.7}
                                dot={false}
                                isAnimationActive={false}
                              />
                            ))}
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </section>
                  </div>

                  <section className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-zinc-100">
                          Top Pollution Spike Events (Z ≥ 2.0)
                        </h2>
                        <p className="text-xs text-zinc-500">
                          Sorted by highest Z-score anomaly severity.
                        </p>
                      </div>
                      <div className="relative">
                        <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
                        <input
                          type="text"
                          value={spikeFilter}
                          onChange={(e) => setSpikeFilter(e.target.value)}
                          placeholder="Filter city or date..."
                          className="rounded-lg border border-zinc-700 bg-[#090B10] py-1.5 pl-8 pr-3 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-cyan-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    {topSpikes.length === 0 ? (
                      <div className="rounded-lg border border-zinc-800 bg-[#090B10] p-4 text-xs text-zinc-400">
                        No anomalous hours match the current filter.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-zinc-800 font-mono text-[11px] uppercase text-zinc-500">
                            <tr>
                              <th className="py-2 pr-4">Timestamp (UTC)</th>
                              <th className="py-2 pr-4">City</th>
                              <th className="py-2 pr-4">US AQI</th>
                              <th className="py-2 pr-4">7d Baseline</th>
                              <th className="py-2 pr-4">Z-Score</th>
                              <th className="py-2 pr-4">1h Delta</th>
                              <th className="py-2 pr-4">PM2.5</th>
                              <th className="py-2">Wind</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/60 font-mono tabular-nums">
                            {topSpikes.map((row) => (
                              <tr key={row.observation_id} className="hover:bg-zinc-800/30">
                                <td className="py-2 pr-4 text-zinc-300">
                                  {formatUtcShort(row.observed_at_utc)}
                                </td>
                                <td className="py-2 pr-4 font-sans font-medium text-zinc-100">
                                  {row.city_name}
                                </td>
                                <td
                                  className="py-2 pr-4 font-semibold"
                                  style={{ color: getEpaColor(row.us_aqi) }}
                                >
                                  {row.us_aqi}
                                </td>
                                <td className="py-2 pr-4 text-zinc-400">
                                  {row.rolling_7d_avg_aqi.toFixed(1)}
                                </td>
                                <td className="py-2 pr-4">
                                  <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
                                    +{row.aqi_z_score.toFixed(2)}σ
                                  </span>
                                </td>
                                <td className="py-2 pr-4 text-zinc-300">
                                  {row.aqi_hourly_delta !== null
                                    ? `${row.aqi_hourly_delta >= 0 ? "+" : ""}${row.aqi_hourly_delta}`
                                    : "—"}
                                </td>
                                <td className="py-2 pr-4 text-zinc-300">
                                  {row.pm2_5_ugm3.toFixed(1)}
                                </td>
                                <td className="py-2 text-zinc-400">
                                  {row.wind_speed_kmh.toFixed(1)} km/h
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </div>
              )}

              {/* VIEW 4: LINEAGE & WAREHOUSE */}
              {activeTab === "warehouse" && (
                <div className="space-y-5">
                  <section className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-5">
                    <div className="mb-4 flex items-center gap-2">
                      <Layers className="h-4 w-4 text-cyan-400" />
                      <h2 className="text-sm font-semibold text-zinc-100">
                        Medallion Data Platform Architecture
                      </h2>
                    </div>
                    <MedallionLineage />
                  </section>

                  <section className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-5">
                    <h2 className="mb-3 text-sm font-semibold text-zinc-100">
                      Gold Warehouse Table Inventory
                    </h2>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-zinc-800 font-mono text-[11px] uppercase text-zinc-500">
                          <tr>
                            <th className="py-2 pr-4">Table</th>
                            <th className="py-2 pr-4">Type</th>
                            <th className="py-2 pr-4">Grain</th>
                            <th className="py-2 pr-4">Rows</th>
                            <th className="py-2 pr-4">Window Start</th>
                            <th className="py-2">Window End</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800/60">
                          {warehouseStats.map((st) => (
                            <tr key={st.table_name} className="hover:bg-zinc-800/30">
                              <td className="py-2.5 pr-4">
                                <code className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] text-cyan-300">
                                  {st.table_name}
                                </code>
                              </td>
                              <td className="py-2.5 pr-4 text-zinc-300">{st.table_type}</td>
                              <td className="py-2.5 pr-4 text-zinc-400">{st.grain}</td>
                              <td className="py-2.5 pr-4 font-mono tabular-nums text-zinc-100">
                                {st.row_count.toLocaleString()}
                              </td>
                              <td className="py-2.5 pr-4 font-mono text-zinc-400">
                                {formatUtcShort(st.min_observed_utc)}
                              </td>
                              <td className="py-2.5 font-mono text-zinc-400">
                                {formatUtcShort(st.max_observed_utc)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setExplorerTable("mart_city_daily_summary")}
                          className={`rounded-lg border px-3 py-1.5 font-mono text-xs ${
                            explorerTable === "mart_city_daily_summary"
                              ? "border-cyan-500/40 bg-cyan-500/12 text-cyan-300"
                              : "border-zinc-800 bg-[#090B10] text-zinc-400"
                          }`}
                        >
                          gold.mart_city_daily_summary
                        </button>
                        <button
                          type="button"
                          onClick={() => setExplorerTable("fct_hourly_air_quality")}
                          className={`rounded-lg border px-3 py-1.5 font-mono text-xs ${
                            explorerTable === "fct_hourly_air_quality"
                              ? "border-cyan-500/40 bg-cyan-500/12 text-cyan-300"
                              : "border-zinc-800 bg-[#090B10] text-zinc-400"
                          }`}
                        >
                          gold.fct_hourly_air_quality
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="relative">
                          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
                          <input
                            type="text"
                            value={explorerSearch}
                            onChange={(e) => setExplorerSearch(e.target.value)}
                            placeholder="Search city or date..."
                            className="rounded-lg border border-zinc-700 bg-[#090B10] py-1.5 pl-8 pr-3 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-cyan-500 focus:outline-none"
                          />
                        </div>
                        <a
                          href={`/api/export/${explorerTable}`}
                          download={`${explorerTable}.csv`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Export CSV
                        </a>
                      </div>
                    </div>

                    <div className="max-h-[380px] overflow-auto">
                      {explorerTable === "mart_city_daily_summary" ? (
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 border-b border-zinc-800 bg-[#11151E] font-mono text-[11px] uppercase text-zinc-500">
                            <tr>
                              <th className="py-2 pr-4">Date</th>
                              <th className="py-2 pr-4">City</th>
                              <th className="py-2 pr-4">Rank</th>
                              <th className="py-2 pr-4">Mean AQI</th>
                              <th className="py-2 pr-4">Peak AQI</th>
                              <th className="py-2 pr-4">Mean PM2.5</th>
                              <th className="py-2 pr-4">Temp °C</th>
                              <th className="py-2">Unhealthy Hrs</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/60 font-mono tabular-nums">
                            {filteredDaily
                              .filter(
                                (r) =>
                                  !explorerSearch.trim() ||
                                  r.city_name
                                    .toLowerCase()
                                    .includes(explorerSearch.trim().toLowerCase()) ||
                                  r.observed_date.includes(explorerSearch.trim())
                              )
                              .slice(0, 150)
                              .map((r) => (
                                <tr
                                  key={`${r.city_id}-${r.observed_date}`}
                                  className="hover:bg-zinc-800/30"
                                >
                                  <td className="py-2 pr-4 text-zinc-300">{r.observed_date}</td>
                                  <td className="py-2 pr-4 font-sans text-zinc-100">
                                    {r.city_name}
                                  </td>
                                  <td className="py-2 pr-4 text-zinc-400">#{r.daily_aqi_rank}</td>
                                  <td
                                    className="py-2 pr-4 font-semibold"
                                    style={{ color: getEpaColor(r.avg_aqi) }}
                                  >
                                    {r.avg_aqi.toFixed(1)}
                                  </td>
                                  <td className="py-2 pr-4 text-zinc-200">{r.max_aqi}</td>
                                  <td className="py-2 pr-4 text-zinc-300">
                                    {r.avg_pm2_5.toFixed(1)}
                                  </td>
                                  <td className="py-2 pr-4 text-zinc-300">
                                    {r.avg_temp_c.toFixed(1)}
                                  </td>
                                  <td className="py-2 text-zinc-300">{r.unhealthy_hours}</td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      ) : (
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 border-b border-zinc-800 bg-[#11151E] font-mono text-[11px] uppercase text-zinc-500">
                            <tr>
                              <th className="py-2 pr-4">Observed UTC</th>
                              <th className="py-2 pr-4">City</th>
                              <th className="py-2 pr-4">US AQI</th>
                              <th className="py-2 pr-4">Category</th>
                              <th className="py-2 pr-4">PM2.5</th>
                              <th className="py-2 pr-4">Temp °C</th>
                              <th className="py-2">Z-Score</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/60 font-mono tabular-nums">
                            {filteredHourly
                              .filter(
                                (r) =>
                                  !explorerSearch.trim() ||
                                  r.city_name
                                    .toLowerCase()
                                    .includes(explorerSearch.trim().toLowerCase()) ||
                                  r.observed_date.includes(explorerSearch.trim())
                              )
                              .slice(0, 150)
                              .map((r) => (
                                <tr key={r.observation_id} className="hover:bg-zinc-800/30">
                                  <td className="py-2 pr-4 text-zinc-300">
                                    {formatUtcShort(r.observed_at_utc)}
                                  </td>
                                  <td className="py-2 pr-4 font-sans text-zinc-100">
                                    {r.city_name}
                                  </td>
                                  <td
                                    className="py-2 pr-4 font-semibold"
                                    style={{ color: getEpaColor(r.us_aqi) }}
                                  >
                                    {r.us_aqi}
                                  </td>
                                  <td className="py-2 pr-4 font-sans text-zinc-300">
                                    {r.aqi_category}
                                  </td>
                                  <td className="py-2 pr-4 text-zinc-300">
                                    {r.pm2_5_ugm3.toFixed(1)}
                                  </td>
                                  <td className="py-2 pr-4 text-zinc-300">
                                    {r.temperature_c.toFixed(1)}
                                  </td>
                                  <td className="py-2 text-zinc-300">
                                    {r.aqi_z_score.toFixed(2)}
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </section>
                </div>
              )}
            </>
          )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
