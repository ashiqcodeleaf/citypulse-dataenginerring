export const EPA_ORDER = [
  "Good",
  "Moderate",
  "Unhealthy for Sensitive Groups",
  "Unhealthy",
  "Very Unhealthy",
  "Hazardous",
] as const;

export const EPA_COLORS: Record<string, string> = {
  Good: "#22C55E",
  Moderate: "#EAB308",
  "Unhealthy for Sensitive Groups": "#F97316",
  Unhealthy: "#EF4444",
  "Very Unhealthy": "#A855F7",
  Hazardous: "#991B1B",
};

export const EPA_SHORT_LABELS: Record<string, string> = {
  Good: "Good",
  Moderate: "Moderate",
  "Unhealthy for Sensitive Groups": "Sensitive",
  Unhealthy: "Unhealthy",
  "Very Unhealthy": "Very Unhealthy",
  Hazardous: "Hazardous",
};

export const CITY_COLORS: Record<string, string> = {
  Delhi: "#F43F5E",
  Kolkata: "#F59E0B",
  Mumbai: "#06B6D4",
  Chennai: "#8B5CF6",
  Bengaluru: "#10B981",
};

export function getEpaCategory(aqi: number): string {
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Moderate";
  if (aqi <= 150) return "Unhealthy for Sensitive Groups";
  if (aqi <= 200) return "Unhealthy";
  if (aqi <= 300) return "Very Unhealthy";
  return "Hazardous";
}

export function getEpaColor(aqi: number): string {
  return EPA_COLORS[getEpaCategory(aqi)] ?? "#06B6D4";
}

export function pearsonCorrelation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  return denom === 0 ? 0 : num / denom;
}

export function formatUtcShort(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}
