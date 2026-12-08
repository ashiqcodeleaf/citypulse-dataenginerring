import { useState } from "react";
import { getEpaCategory, getEpaColor } from "../lib/epa";
import type { HourlyFact } from "../types";

interface Props {
  hourlyData: HourlyFact[];
}

export function DiurnalHeatmap({ hourlyData }: Props) {
  const [hovered, setHovered] = useState<{
    city: string;
    hour: number;
    avgAqi: number;
  } | null>(null);

  const cities = Array.from(new Set(hourlyData.map((d) => d.city_name))).sort();
  const hours = Array.from({ length: 24 }, (_, h) => h);

  const lookup = new Map<string, { sum: number; count: number }>();
  for (const row of hourlyData) {
    const key = `${row.city_name}|${row.observed_hour_utc}`;
    const prev = lookup.get(key) ?? { sum: 0, count: 0 };
    lookup.set(key, { sum: prev.sum + row.us_aqi, count: prev.count + 1 });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <div className="min-w-[740px]">
          <div className="mb-1.5 grid grid-cols-[100px_repeat(24,minmax(0,1fr))] gap-1 text-center font-mono text-[10px] text-zinc-500">
            <div className="text-left">City \ UTC</div>
            {hours.map((h) => (
              <div key={h}>{String(h).padStart(2, "0")}</div>
            ))}
          </div>

          <div className="flex flex-col gap-1.5">
            {cities.map((city) => (
              <div
                key={city}
                className="grid grid-cols-[100px_repeat(24,minmax(0,1fr))] items-center gap-1"
              >
                <div className="truncate pr-2 text-xs font-medium text-zinc-200">
                  {city}
                </div>
                {hours.map((h) => {
                  const bucket = lookup.get(`${city}|${h}`);
                  const avg = bucket ? bucket.sum / bucket.count : 0;
                  const bg = bucket ? getEpaColor(avg) : "#181C26";
                  const opacity = bucket ? Math.min(0.92, 0.38 + (avg / 280) * 0.54) : 0.4;

                  return (
                    <div
                      key={h}
                      onMouseEnter={() =>
                        bucket && setHovered({ city, hour: h, avgAqi: avg })
                      }
                      onMouseLeave={() => setHovered(null)}
                      style={{ backgroundColor: bg, opacity }}
                      className="flex h-8 cursor-default items-center justify-center rounded-[5px] border border-black/20 font-mono text-[10px] font-medium text-zinc-950 transition-transform hover:scale-105 hover:border-white/60"
                      title={
                        bucket
                          ? `${city} @ ${String(h).padStart(2, "0")}:00 UTC — Mean AQI ${avg.toFixed(1)}`
                          : "No data"
                      }
                    >
                      {bucket ? Math.round(avg) : "—"}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/70 pt-2.5 text-xs text-zinc-400">
        <div>
          {hovered ? (
            <span>
              <strong className="text-zinc-100">{hovered.city}</strong> at{" "}
              <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-cyan-300">
                {String(hovered.hour).padStart(2, "0")}:00 UTC
              </code>{" "}
              — Mean AQI{" "}
              <strong style={{ color: getEpaColor(hovered.avgAqi) }}>
                {hovered.avgAqi.toFixed(1)}
              </strong>{" "}
              ({getEpaCategory(hovered.avgAqi)})
            </span>
          ) : (
            <span>Hover any cell to inspect hourly average US AQI across UTC hours.</span>
          )}
        </div>
        <span className="font-mono text-[11px] text-zinc-500">
          IST = UTC + 05:30
        </span>
      </div>
    </div>
  );
}
