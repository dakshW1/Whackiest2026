/**
 * Today's forecast from Open-Meteo (free, no key), for the heat and storm watch.
 * Returns null on any failure or in tests: an automation must never wait on weather.
 */
export interface DayForecast {
  date: string;
  tempMax: number;
  tempMin: number;
  feelsLike: number;
  rainMm: number;
  rainChance: number;
  uv: number;
  code: number;
  gust: number;
}

export async function todayForecast(lat?: number, lon?: number): Promise<DayForecast | null> {
  if (lat === undefined || lon === undefined || process.env.VITEST) return null;
  try {
    const q = "temperature_2m_max,temperature_2m_min,apparent_temperature_max,precipitation_sum,precipitation_probability_max,uv_index_max,weather_code,wind_gusts_10m_max";
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=${q}&timezone=auto&forecast_days=1`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const d = ((await res.json()) as { daily?: Record<string, (number | string)[]> }).daily;
    if (!d) return null;
    const n = (k: string) => Number(d[k]?.[0] ?? 0);
    return {
      date: String(d.time?.[0] ?? ""), tempMax: n("temperature_2m_max"), tempMin: n("temperature_2m_min"), feelsLike: n("apparent_temperature_max"),
      rainMm: n("precipitation_sum"), rainChance: n("precipitation_probability_max"), uv: n("uv_index_max"), code: n("weather_code"), gust: n("wind_gusts_10m_max"),
    };
  } catch {
    return null;
  }
}
