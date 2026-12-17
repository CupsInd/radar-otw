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

export interface ViewportRainGrid {
  rows: number;
  cols: number;
  south: number;
  north: number;
  west: number;
  east: number;
  dbzGrid: number[][]; // [row 0..rows-1 (south->north)][col 0..cols-1 (west->east)]
}

const gridCache = new Map<string, { ts: number; data: ViewportRainGrid }>();

/**
 * Fetch a 7x7 (49-point) live precipitation grid covering the visible map bounds in 1 free Open-Meteo call.
 * Eliminates visual radar blind spots (e.g., Surabaya-Sidoarjo-Malang when RainViewer has no Juanda feed).
 */
export async function fetchViewportRainGrid(bounds: {
  south: number;
  north: number;
  west: number;
  east: number;
}): Promise<ViewportRainGrid | null> {
  const rows = 7;
  const cols = 7;

  // Slightly pad bounds by 10% so edges don't look clipped
  const latSpan = Math.max(0.25, Math.min(8, bounds.north - bounds.south));
  const lngSpan = Math.max(0.25, Math.min(10, bounds.east - bounds.west));
  const midLat = (bounds.south + bounds.north) / 2;
  const midLng = (bounds.west + bounds.east) / 2;

  const south = midLat - latSpan * 0.55;
  const north = midLat + latSpan * 0.55;
  const west = midLng - lngSpan * 0.55;
  const east = midLng + lngSpan * 0.55;

  const cacheKey = `${south.toFixed(1)},${north.toFixed(1)},${west.toFixed(1)},${east.toFixed(1)}`;
  const cached = gridCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const lats: string[] = [];
  const lngs: string[] = [];
  for (let r = 0; r < rows; r++) {
    const lat = south + (r / (rows - 1)) * (north - south);
    for (let c = 0; c < cols; c++) {
      const lng = west + (c / (cols - 1)) * (east - west);
      lats.push(lat.toFixed(3));
      lngs.push(lng.toFixed(3));
    }
  }

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lats.join(',')}&longitude=${lngs.join(',')}` +
      `&current=precipitation,weather_code&timezone=Asia%2FJakarta`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;

    const raw = (await res.json()) as Array<{
      current?: { interval?: number; precipitation?: number; weather_code?: number };
    }>;
    if (!Array.isArray(raw) || raw.length !== rows * cols) return null;

    const dbzGrid: number[][] = [];
    for (let r = 0; r < rows; r++) {
      const rowVals: number[] = [];
      for (let c = 0; c < cols; c++) {
        const cur = raw[r * cols + c]?.current;
        const intervalSec = cur?.interval && cur.interval > 0 ? cur.interval : 900;
        const precipMmH = ((cur?.precipitation ?? 0) * 3600) / intervalSec;
        const code = cur?.weather_code ?? 0;
        // Filter out ultra-trace noise (<0.05 mm/h with non-rain code)
        const dbz = precipMmH >= 0.05 || code >= 51 ? precipAndCodeToDbz(precipMmH, code) : 0;
        rowVals.push(dbz);
      }
      dbzGrid.push(rowVals);
    }

    const result: ViewportRainGrid = { rows, cols, south, north, west, east, dbzGrid };
    gridCache.set(cacheKey, { ts: Date.now(), data: result });
    return result;
  } catch {
    return null;
  }
}

function dbzToOverlayRgba(dbz: number): [number, number, number, number] {
  if (dbz < 14) return [0, 0, 0, 0];
  if (dbz < 24) {
    // Light drizzle: sky blue
    const t = (dbz - 14) / 10;
    return [56, 189, 248, Math.round(55 + t * 85)];
  }
  if (dbz < 34) {
    // Light-moderate rain: emerald green (BMKG style)
    const t = (dbz - 24) / 10;
    return [
      Math.round(56 - t * 22),
      Math.round(189 + t * 8),
      Math.round(248 - t * 154),
      Math.round(140 + t * 35),
    ];
  }
  if (dbz < 44) {
    // Moderate-heavy rain: amber yellow
    const t = (dbz - 34) / 10;
    return [
      Math.round(34 + t * 216),
      Math.round(197 + t * 7),
      Math.round(94 - t * 73),
      Math.round(175 + t * 25),
    ];
  }
  if (dbz < 52) {
    // Heavy rain: orange -> crimson red
    const t = (dbz - 44) / 8;
    return [
      Math.round(250 - t * 11),
      Math.round(204 - t * 136),
      Math.round(21 + t * 47),
      Math.round(200 + t * 25),
    ];
  }
  // Extreme storm: crimson-magenta
  return [236, 72, 153, 230];
}

/**
 * Render a 7x7 dBZ grid into a smooth bilinear-interpolated PNG data URL for Leaflet L.imageOverlay.
 */
export function renderRainGridToDataUrl(grid: ViewportRainGrid): string | null {
  if (typeof document === 'undefined') return null;

  const width = 220;
  const height = 220;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(width, height);
  const { rows, cols, dbzGrid } = grid;

  for (let py = 0; py < height; py++) {
    // Canvas y=0 is north (row = rows - 1), y=height-1 is south (row = 0)
    const gy = (1 - py / (height - 1)) * (rows - 1);
    const r0 = Math.floor(gy);
    const r1 = Math.min(rows - 1, r0 + 1);
    const fy = gy - r0;

    for (let px = 0; px < width; px++) {
      const gx = (px / (width - 1)) * (cols - 1);
      const c0 = Math.floor(gx);
      const c1 = Math.min(cols - 1, c0 + 1);
      const fx = gx - c0;

      const v00 = dbzGrid[r0][c0];
      const v10 = dbzGrid[r0][c1];
      const v01 = dbzGrid[r1][c0];
      const v11 = dbzGrid[r1][c1];

      const top = v00 * (1 - fx) + v10 * fx;
      const bot = v01 * (1 - fx) + v11 * fx;
      const dbz = top * (1 - fy) + bot * fy;

      const [r, g, b, a] = dbzToOverlayRgba(dbz);
      const idx = (py * width + px) * 4;
      img.data[idx] = r;
      img.data[idx + 1] = g;
      img.data[idx + 2] = b;
      img.data[idx + 3] = a;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}
