import { buildSingleRadarTileUrl, formatWibTime } from './rainviewer';
import { fetchRouteWeatherPoints } from './weather';
import type { RadarFrame, RouteAnalysis, RouteData, RouteSegment, VerdictLevel } from './types';

// In-memory LRU-like cache for decoded 256x256 tile pixel buffers
const tileCache = new Map<string, ImageData | null>();
const MAX_TILE_CACHE = 80;

function trimCache() {
  if (tileCache.size <= MAX_TILE_CACHE) return;
  const firstKey = tileCache.keys().next().value;
  if (firstKey) tileCache.delete(firstKey);
}

/**
 * Convert WGS84 lat/lng to Web Mercator tile coordinates and pixel offset inside 256x256 tile.
 */
function latLngToTilePixel(lat: number, lng: number, zoom: number) {
  const n = Math.pow(2, zoom);
  const latRad = (lat * Math.PI) / 180;
  const xFloat = ((lng + 180) / 360) * n;
  const yFloat =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const tx = Math.floor(xFloat);
  const ty = Math.floor(yFloat);
  const px = Math.min(255, Math.max(0, Math.floor((xFloat - tx) * 256)));
  const py = Math.min(255, Math.max(0, Math.floor((yFloat - ty) * 256)));

  return { tx, ty, px, py };
}

/**
 * Convert RGB to HSV (H in [0, 360), S in [0, 1], V in [0, 1]).
 */
function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : d / max;
  const v = max;
  return [h, s, v];
}

/**
 * Estimate radar reflectivity (dBZ) directly from RainViewer Universal Blue (color=2) RGBA pixel.
 * Zero Vision AI — pure deterministic pixel math!
 *
 * Universal Blue ramp (low -> high intensity):
 * - Transparent (a < 20): 0 dBZ (no rain)
 * - Pale/Light Blue & Cyan (H 185-230, light): 15-28 dBZ (gerimis / hujan ringan)
 * - Deep Blue / Indigo (H 215-260, darker): 28-36 dBZ (hujan sedang)
 * - Yellow / Gold (H 40-70): 36-45 dBZ (hujan sedang-lebat)
 * - Orange (H 18-40): 45-52 dBZ (hujan lebat)
 * - Red (H 0-18 or 340-360): 52-58 dBZ (hujan sangat lebat)
 * - Magenta / Pink / White-Pink (H 275-340 or high V low S): 58-65 dBZ (badai / ekstrem)
 */
export function rgbaToDbz(r: number, g: number, b: number, a: number): number {
  if (a < 20) return 0;

  const [h, s, v] = rgbToHsv(r, g, b);

  // Near-white core in storm cells
  if (v > 0.9 && s < 0.25 && a > 180) {
    return 62;
  }

  // Magenta / Violet-Pink (extreme hail/storm)
  if (h >= 275 && h < 340) {
    return 58 + Math.round(((340 - h) / 65) * 6);
  }

  // Crimson / Red (very heavy rain)
  if (h >= 340 || h < 18) {
    return 52 + Math.round((1 - Math.min(h, 18) / 18) * 6);
  }

  // Orange (heavy rain)
  if (h >= 18 && h < 42) {
    return 44 + Math.round(((42 - h) / 24) * 8);
  }

  // Yellow / Amber (moderate-heavy rain)
  if (h >= 42 && h < 75) {
    return 36 + Math.round(((75 - h) / 33) * 8);
  }

  // Green / Teal (light-moderate)
  if (h >= 75 && h < 165) {
    return 28 + Math.round(((165 - h) / 90) * 8);
  }

  // Cyan / Blue (Universal Blue light -> moderate rain)
  if (h >= 165 && h < 275) {
    // In Universal Blue, darker/more saturated blue = heavier than pale sky blue
    const intensity = s * 0.6 + (1 - v) * 0.4;
    return Math.round(16 + intensity * 18); // 16..34 dBZ
  }

  return 18;
}

export function dbzToVerdictLevel(dbz: number): VerdictLevel {
  if (dbz >= 44) return 'heavy';
  if (dbz >= 32) return 'moderate';
  if (dbz >= 15) return 'drizzle';
  return 'clear';
}

export function levelToRouteColor(level: VerdictLevel): string {
  switch (level) {
    case 'heavy':
      return '#EF4444'; // Crimson red
    case 'moderate':
      return '#F59E0B'; // Amber
    case 'drizzle':
      return '#38BDF8'; // Sky cyan
    case 'clear':
    default:
      return '#22C55E'; // Emerald green
  }
}

async function loadImagePixels(url: string): Promise<ImageData | null> {
  if (tileCache.has(url)) {
    return tileCache.get(url) ?? null;
  }

  const loadViaImg = (src: string): Promise<ImageData | null> =>
    new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 256;
          canvas.height = 256;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0, 256, 256);
          resolve(ctx.getImageData(0, 0, 256, 256));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });

  // Try direct CORS fetch first, fallback to our server proxy if blocked
  let data = await loadViaImg(url);
  if (!data) {
    const proxyUrl = `/api/radar-tile?url=${encodeURIComponent(url)}`;
    data = await loadViaImg(proxyUrl);
  }

  trimCache();
  tileCache.set(url, data);
  return data;
}

function sampleMaxDbzAroundPixel(img: ImageData | null, px: number, py: number): number {
  if (!img) return 0;
  let maxDbz = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = Math.min(255, Math.max(0, px + dx));
      const y = Math.min(255, Math.max(0, py + dy));
      const idx = (y * 256 + x) * 4;
      const dbz = rgbaToDbz(
        img.data[idx],
        img.data[idx + 1],
        img.data[idx + 2],
        img.data[idx + 3]
      );
      if (dbz > maxDbz) maxDbz = dbz;
    }
  }
  return maxDbz;
}

/**
 * Sample RainViewer radar pixels along the entire route and split into colored segments.
 */
export async function analyzeRouteWeather(
  route: RouteData,
  host: string,
  frame: RadarFrame
): Promise<RouteAnalysis> {
  const zoom = 7; // Ideal radar tile zoom (~1.2km/px) — fast & covers 100+ km in 1-2 tiles
  const coords = route.coordinates;
  const targetSegmentCount = Math.min(36, Math.max(8, Math.floor(coords.length / 4)));
  const step = Math.max(1, Math.floor((coords.length - 1) / targetSegmentCount));

  // Build chunks of coordinates
  const chunks: [number, number][][] = [];
  for (let i = 0; i < coords.length - 1; i += step) {
    const end = Math.min(coords.length - 1, i + step);
    chunks.push(coords.slice(i, end + 1));
  }
  if (chunks.length === 0 && coords.length >= 2) {
    chunks.push(coords);
  }

  // Determine unique tiles needed
  const tileUrlSet = new Set<string>();
  const sampleMeta = chunks.map((chunk) => {
    const mid = chunk[Math.floor(chunk.length / 2)];
    const { tx, ty, px, py } = latLngToTilePixel(mid[0], mid[1], zoom);
    const url = buildSingleRadarTileUrl(host, frame.path, zoom, tx, ty);
    tileUrlSet.add(url);
    return { chunk, url, px, py };
  });

  // Prepare 5 evenly spaced points along the route for Open-Meteo blind-spot fusion (near LIVE only)
  const useHybridOpenMeteo = frame.isLive || frame.offsetMinutes >= -10;
  const sampleIndices = [0, 0.25, 0.5, 0.75, 1].map((t) =>
    Math.min(coords.length - 1, Math.floor(t * (coords.length - 1)))
  );
  const omSamplePoints = sampleIndices.map((idx) => ({
    lat: coords[idx][0],
    lng: coords[idx][1],
  }));

  // Load radar tiles + Open-Meteo batch concurrently
  const uniqueUrls = Array.from(tileUrlSet);
  const [loadedEntries, omPoints] = await Promise.all([
    Promise.all(uniqueUrls.map(async (u) => [u, await loadImagePixels(u)] as const)),
    useHybridOpenMeteo ? fetchRouteWeatherPoints(omSamplePoints) : Promise.resolve(null),
  ]);
  const tileMap = new Map<string, ImageData | null>(loadedEntries);

  let maxDbz = 0;
  let rainSegments = 0;
  let heavySegments = 0;
  let usedOpenMeteoBoost = false;

  const segments: RouteSegment[] = sampleMeta.map(({ chunk, url, px, py }, segIdx) => {
    const radarDbz = sampleMaxDbzAroundPixel(tileMap.get(url) ?? null, px, py);
    let dbz = radarDbz;

    if (omPoints && omPoints.length > 0) {
      const progress = sampleMeta.length > 1 ? segIdx / (sampleMeta.length - 1) : 0;
      const omIdx = Math.min(omPoints.length - 1, Math.round(progress * (omPoints.length - 1)));
      const omDbz = omPoints[omIdx]?.dbz ?? 0;
      if (omDbz > radarDbz) {
        dbz = omDbz;
        usedOpenMeteoBoost = true;
      }
    }

    const level = dbzToVerdictLevel(dbz);
    if (dbz > maxDbz) maxDbz = dbz;
    if (level !== 'clear') rainSegments++;
    if (level === 'heavy') heavySegments++;
    return {
      coords: chunk,
      dbz,
      level,
      color: levelToRouteColor(level),
    };
  });

  const rainPercent = Math.round((rainSegments / Math.max(1, segments.length)) * 100);
  const distanceKm = Number((route.distanceMeters / 1000).toFixed(1));
  const durationMin = Math.max(1, Math.round(route.durationSeconds / 60));

  let verdict: VerdictLevel = 'clear';
  if (maxDbz >= 44 || heavySegments >= 2) {
    verdict = 'heavy';
  } else if (maxDbz >= 32 || rainPercent >= 45) {
    verdict = 'moderate';
  } else if (maxDbz >= 15 || rainSegments > 0) {
    verdict = 'drizzle';
  }

  const timeLabel = frame.isLive
    ? `saat ini (${formatWibTime(frame.time)})`
    : frame.offsetMinutes > 0
      ? `prediksi +${frame.offsetMinutes} menit (${formatWibTime(frame.time)})`
      : `pukul ${formatWibTime(frame.time)}`;

  let headline = 'Aman Gas!';
  let summary = `Jalur ${distanceKm} km (${durationMin} mnt) terpantau cerah tanpa hujan aktif pada ${timeLabel}.`;
  let voiceText = `Kondisi jalur menuju ${route.destinationLabel} berjarak ${distanceKm} kilometer, estimasi ${durationMin} menit. Status aman gas! Pada ${timeLabel}, tidak terdeteksi hujan di sepanjang rute.`;

  if (verdict === 'drizzle') {
    headline = 'Gerimis di Jalur';
    summary = `Terpantau gerimis ringan (${maxDbz} dBZ) di sekitar ${rainPercent}% jalur pada ${timeLabel}. Masih aman, tetap sedia jas hujan.`;
    voiceText = `Perhatian untuk rute menuju ${route.destinationLabel}, jarak ${distanceKm} kilometer, estimasi ${durationMin} menit. Terpantau gerimis ringan dengan puncak ${maxDbz} desibel di sekitar ${rainPercent} persen jalur pada ${timeLabel}. Tetap sedia jas hujan.`;
  } else if (verdict === 'moderate') {
    headline = 'Hujan Sedang';
    summary = `Hujan sedang (${maxDbz} dBZ) melintasi ${rainPercent}% rute pada ${timeLabel}. Disarankan pakai jas hujan atau cek pergerakan awan.`;
    voiceText = `Waspada hujan sedang menuju ${route.destinationLabel}. Puncak intensitas ${maxDbz} desibel mengenai ${rainPercent} persen rute pada ${timeLabel}. Gunakan jas hujan atau pertimbangkan tunda keberangkatan.`;
  } else if (verdict === 'heavy') {
    headline = 'Hujan Lebat — Waspada!';
    summary = `Terdeteksi sel hujan lebat (${maxDbz} dBZ) di ${rainPercent}% jalur pada ${timeLabel}. Sebaiknya tunda perjalanan atau cari rute alternatif.`;
    voiceText = `Peringatan hujan lebat di jalur menuju ${route.destinationLabel}! Puncak radar mencapai ${maxDbz} desibel mengenai ${rainPercent} persen rute pada ${timeLabel}. Sangat disarankan menunda keberangkatan sampai hujan mereda.`;
  }

  return {
    verdict,
    headline,
    summary,
    voiceText,
    maxDbz,
    rainPercent,
    distanceKm,
    durationMin,
    segments,
    sampledFrameTime: frame.time,
    dataSource: usedOpenMeteoBoost ? 'hybrid' : 'radar',
  };
}
