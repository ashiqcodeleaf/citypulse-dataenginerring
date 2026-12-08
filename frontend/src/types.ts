export interface City {
  city_id: string;
  city_name: string;
  state: string;
  region: string;
  latitude: number;
  longitude: number;
  population_millions: number;
  climate_zone: string;
}

export interface MetadataResponse {
  cities: City[];
  min_date: string;
  max_date: string;
  last_ingested_utc: string;
  total_observations: number;
}

export interface HourlyFact {
  observation_id: string;
  city_id: string;
  city_name: string;
  state: string;
  region: string;
  latitude: number;
  longitude: number;
  population_millions: number;
  climate_zone: string;
  observed_date: string;
  day_name: string;
  is_weekend: boolean;
  observed_at_utc: string;
  observed_hour_utc: number;
  temperature_c: number;
  relative_humidity_pct: number;
  wind_speed_kmh: number;
  pm2_5_ugm3: number;
  pm10_ugm3: number;
  us_aqi: number;
  aqi_category: string;
  rolling_24h_avg_aqi: number;
  rolling_7d_avg_aqi: number;
  aqi_hourly_delta: number | null;
  aqi_z_score: number;
  is_aqi_anomaly: boolean;
  ingested_at_utc: string;
}

export interface DailySummary {
  city_id: string;
  city_name: string;
  region: string;
  latitude: number;
  longitude: number;
  population_millions: number;
  climate_zone: string;
  observed_date: string;
  hours_observed: number;
  avg_aqi: number;
  max_aqi: number;
  min_aqi: number;
  avg_pm2_5: number;
  max_pm2_5: number;
  avg_pm10: number;
  avg_temp_c: number;
  avg_humidity_pct: number;
  avg_wind_speed_kmh: number;
  unhealthy_hours: number;
  anomaly_hours: number;
  daily_aqi_rank: number;
}

export interface WarehouseStat {
  table_name: string;
  table_type: string;
  grain: string;
  row_count: number;
  min_observed_utc: string | null;
  max_observed_utc: string | null;
  max_ingested_at: string | null;
}

export type ViewTab = "overview" | "weather" | "anomalies" | "warehouse" | "docs";

export interface DocSummary {
  filename: string;
  title: string;
}

export interface DocContent {
  filename: string;
  title: string;
  content: string;
}
