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
