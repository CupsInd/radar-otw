import type { CurrentWeather, LatLng } from './types';

function decodeWmoCode(code: number): { label: string; emoji: string; isRainy: boolean } {
  if (code === 0) return { label: 'Cerah', emoji: '☀️', isRainy: false };
  if (code === 1) return { label: 'Cerah Berawan', emoji: '🌤️', isRainy: false };
  if (code === 2) return { label: 'Berawan Sebagian', emoji: '⛅', isRainy: false };
  if (code === 3) return { label: 'Mendung', emoji: '☁️', isRainy: false };
  if (code === 45 || code === 48) return { label: 'Berkabut', emoji: '🌫️', isRainy: false };
  if (code >= 51 && code <= 57) return { label: 'Gerimis', emoji: '🌦️', isRainy: true };
  if (code === 61 || code === 80) return { label: 'Hujan Ringan', emoji: '🌦️', isRainy: true };
  if (code === 63 || code === 81) return { label: 'Hujan Sedang', emoji: '🌧️', isRainy: true };
  if (code === 65 || code === 82) return { label: 'Hujan Lebat', emoji: '⛈️', isRainy: true };
  if (code >= 95) return { label: 'Hujan Petir', emoji: '⛈️', isRainy: true };
  return { label: 'Berawan', emoji: '☁️', isRainy: false };
}

/**
 * Fetch live current weather from Open-Meteo (100% free, Rp 0, no API key).
 */
export async function fetchCurrentWeather(pos: LatLng): Promise<CurrentWeather | null> {
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${pos.lat.toFixed(4)}&longitude=${pos.lng.toFixed(4)}` +
      `&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m&timezone=Asia%2FJakarta`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        precipitation?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
    };
    const cur = data.current;
    if (!cur || typeof cur.temperature_2m !== 'number') return null;

    const code = cur.weather_code ?? 0;
    const decoded = decodeWmoCode(code);

    return {
      tempC: Math.round(cur.temperature_2m),
      humidity: Math.round(cur.relative_humidity_2m ?? 0),
      precipitationMm: Number((cur.precipitation ?? 0).toFixed(1)),
      windKmh: Math.round(cur.wind_speed_10m ?? 0),
      weatherCode: code,
      label: decoded.label,
      emoji: decoded.emoji,
      isRainy: decoded.isRainy || (cur.precipitation ?? 0) > 0,
    };
  } catch {
    return null;
  }
}

export interface RoutePointWeather {
  dbz: number;
  precipMmH: number;
  weatherCode: number;
  label: string;
}

const routeWeatherCache = new Map<string, { ts: number; data: RoutePointWeather[] }>();
const CACHE_TTL_MS = 180_000; // 3 menit

/**
 * Convert rain rate (mm/h) + WMO weather code to equivalent radar reflectivity (dBZ)
 * using the standard Marshall-Palmer relation Z = 200 * R^1.6, dBZ = 10 * log10(Z).
 */
export function precipAndCodeToDbz(precipMmH: number, weatherCode: number): number {
  let dbz = 0;
  if (precipMmH > 0.05) {
    const z = 200 * Math.pow(precipMmH, 1.6);
    dbz = Math.round(10 * Math.log10(Math.max(1, z)));
  }

  // WMO code floor so convective/thunderstorm cells are never under-reported
  let codeFloor = 0;
  if (weatherCode >= 95) codeFloor = 46;
  else if (weatherCode === 65 || weatherCode === 82) codeFloor = 45;
  else if (weatherCode === 63 || weatherCode === 81) codeFloor = 34;
  else if (weatherCode === 61 || weatherCode === 80) codeFloor = 24;
  else if (weatherCode >= 51 && weatherCode <= 57) codeFloor = 18;

  return Math.min(62, Math.max(dbz, codeFloor));
}

/**
 * Fetch live precipitation for multiple points along a route in ONE single Open-Meteo batch request (Rp 0).
 */
export async function fetchRouteWeatherPoints(points: LatLng[]): Promise<RoutePointWeather[] | null> {
  if (points.length === 0) return null;

  const key = points.map((p) => `${p.lat.toFixed(2)},${p.lng.toFixed(2)}`).join('|');
  const cached = routeWeatherCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  try {
    const lats = points.map((p) => p.lat.toFixed(4)).join(',');
    const lngs = points.map((p) => p.lng.toFixed(4)).join(',');
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lngs}` +
      `&current=precipitation,rain,weather_code&timezone=Asia%2FJakarta`;

    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;

    const raw = (await res.json()) as
      | Array<{ current?: { interval?: number; precipitation?: number; weather_code?: number } }>
      | { current?: { interval?: number; precipitation?: number; weather_code?: number } };

    const list = Array.isArray(raw) ? raw : [raw];
    const parsed: RoutePointWeather[] = list.map((item) => {
      const cur = item.current;
      const intervalSec = cur?.interval && cur.interval > 0 ? cur.interval : 900;
      const precipPerHour = ((cur?.precipitation ?? 0) * 3600) / intervalSec;
      const code = cur?.weather_code ?? 0;
      const decoded = decodeWmoCode(code);
      return {
        dbz: precipAndCodeToDbz(precipPerHour, code),
        precipMmH: Number(precipPerHour.toFixed(1)),
        weatherCode: code,
        label: decoded.label,
      };
    });

    routeWeatherCache.set(key, { ts: Date.now(), data: parsed });
    return parsed;
  } catch {
    return null;
  }
}
