import { useState } from "react";
import { MapPin } from "lucide-react";
import { getEpaCategory, getEpaColor } from "../lib/epa";

export interface CityMapPoint {
  city_name: string;
  region: string;
  climate_zone: string;
  population_millions: number;
  latitude: number;
  longitude: number;
  avg_aqi: number;
  peak_aqi: number;
  avg_pm2_5: number;
  unhealthy_hours: number;
}

interface Props {
  cities: CityMapPoint[];
}

// Simplified India silhouette polygon in [lon, lat] degrees for clean dark telemetry rendering.
const INDIA_OUTLINE: Array<[number, number]> = [
  [74.2, 35.4],
  [77.8, 35.5],
  [79.4, 32.8],
  [78.9, 31.2],
  [81.1, 30.2],
  [84.5, 27.6],
  [88.2, 27.9],
  [89.8, 26.8],
  [92.8, 27.8],
  [97.1, 28.2],
  [95.4, 25.4],
  [93.2, 23.6],
  [92.5, 22.0],
  [89.1, 21.8],
  [87.6, 21.6],
  [85.2, 19.3],
  [82.2, 16.5],
  [80.4, 13.4],
  [79.9, 10.2],
  [77.6, 8.1],
  [76.2, 9.9],
  [74.7, 13.5],
  [73.3, 16.8],
  [72.7, 19.6],
  [72.6, 21.4],
  [69.1, 22.4],
  [68.4, 23.8],
  [70.8, 25.0],
  [71.1, 27.8],
  [73.8, 29.8],
  [74.5, 31.8],
  [74.2, 35.4],
];

const LON_MIN = 67.0;
const LON_MAX = 98.5;
const LAT_MIN = 6.5;
const LAT_MAX = 36.8;
const WIDTH = 420;
const HEIGHT = 400;

function project(lon: number, lat: number): { x: number; y: number } {
  const x = ((lon - LON_MIN) / (LON_MAX - LON_MIN)) * (WIDTH - 48) + 24;
  const y = HEIGHT - 24 - ((lat - LAT_MIN) / (LAT_MAX - LAT_MIN)) * (HEIGHT - 48);
  return { x, y };
}

export function IndiaTelemetryMap({ cities }: Props) {
  const [activeCity, setActiveCity] = useState<string | null>(
    cities[0]?.city_name ?? null
  );

  const selected =
    cities.find((c) => c.city_name === activeCity) ?? cities[0] ?? null;

  const outlinePath =
    INDIA_OUTLINE.map(([lon, lat], idx) => {
      const { x, y } = project(lon, lat);
      return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ") + " Z";

  return (
    <div className="flex flex-col gap-3">
      <div className="relative rounded-xl border border-zinc-800/80 bg-[#090B10] p-3">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="h-[300px] w-full select-none"
          role="img"
          aria-label="India Air Quality Spatial Map"
        >
          <defs>
            <radialGradient id="indiaFill" cx="50%" cy="45%" r="55%">
              <stop offset="0%" stopColor="#162032" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#0F141D" stopOpacity="0.9" />
            </radialGradient>
          </defs>

          {/* Subtle lat/lon telemetry grid */}
          {[10, 15, 20, 25, 30].map((lat) => {
            const { y } = project(LON_MIN, lat);
            return (
              <line
                key={`lat-${lat}`}
                x1={16}
                x2={WIDTH - 16}
                y1={y}
                y2={y}
                stroke="#1E293B"
                strokeDasharray="3 4"
                strokeWidth={0.8}
              />
            );
          })}
          {[72, 78, 84, 90].map((lon) => {
            const { x } = project(lon, LAT_MIN);
            return (
              <line
                key={`lon-${lon}`}
                x1={x}
                x2={x}
                y1={16}
                y2={HEIGHT - 16}
                stroke="#1E293B"
                strokeDasharray="3 4"
                strokeWidth={0.8}
              />
            );
          })}

          <path
            d={outlinePath}
            fill="url(#indiaFill)"
            stroke="#334155"
            strokeWidth={1.4}
            strokeLinejoin="round"
          />

          {cities.map((city) => {
            const { x, y } = project(city.longitude, city.latitude);
            const color = getEpaColor(city.avg_aqi);
            const radius = Math.max(7, Math.min(18, 5 + city.avg_pm2_5 / 12));
            const isSelected = selected?.city_name === city.city_name;

            return (
              <g
                key={city.city_name}
                className="cursor-pointer"
                onMouseEnter={() => setActiveCity(city.city_name)}
                onClick={() => setActiveCity(city.city_name)}
              >
                <circle
                  cx={x}
                  cy={y}
                  r={radius + 6}
                  fill={color}
                  fillOpacity={isSelected ? 0.25 : 0.12}
                />
                <circle
                  cx={x}
                  cy={y}
                  r={radius}
                  fill={color}
                  fillOpacity={0.85}
                  stroke={isSelected ? "#F8FAFC" : "#090B10"}
                  strokeWidth={isSelected ? 2 : 1.2}
                />
                <text
                  x={x}
                  y={y - radius - 6}
                  textAnchor="middle"
                  className="fill-zinc-200 text-[11px] font-medium"
                >
                  {city.city_name} ({city.avg_aqi.toFixed(0)})
                </text>
              </g>
            );
          })}
        </svg>

        {selected && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800/80 bg-[#11151E] px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2">
              <MapPin className="h-3.5 w-3.5 text-cyan-400" />
              <span className="font-semibold text-zinc-100">{selected.city_name}</span>
              <span className="text-zinc-500">
                {selected.region} · {selected.climate_zone}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
              <span>
                <span className="text-zinc-500">Mean AQI </span>
                <span style={{ color: getEpaColor(selected.avg_aqi) }} className="font-semibold">
                  {selected.avg_aqi.toFixed(1)}
                </span>{" "}
                <span className="text-zinc-500">({getEpaCategory(selected.avg_aqi)})</span>
              </span>
              <span>
                <span className="text-zinc-500">PM2.5 </span>
                <span className="text-zinc-200">{selected.avg_pm2_5.toFixed(1)} µg/m³</span>
              </span>
              <span>
                <span className="text-zinc-500">Unhealthy </span>
                <span className="text-zinc-200">{selected.unhealthy_hours} hrs</span>
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
