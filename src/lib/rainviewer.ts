import type { RadarFrame, RadarTimelineData } from './types';

interface RainViewerApiResponse {
  version: string;
  generated: number;
  host: string;
  radar?: {
    past?: { time: number; path: string }[];
    nowcast?: { time: number; path: string }[];
  };
}

export const RAINVIEWER_COLOR_SCHEME = 2; // Universal Blue (high contrast on dark map)
export const RAINVIEWER_TILE_OPTIONS = '1_1'; // smooth=1, snow=1

export async function fetchRadarTimeline(): Promise<RadarTimelineData> {
  const res = await fetch('https://api.rainviewer.com/public/weather-maps.json', {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`RainViewer API failed (${res.status})`);
  }
  const data = (await res.json()) as RainViewerApiResponse;
  const host = data.host || 'https://tilecache.rainviewer.com';
  const pastRaw = data.radar?.past ?? [];
  const nowcastRaw = data.radar?.nowcast ?? [];

  if (pastRaw.length === 0) {
    throw new Error('Tidak ada frame radar tersedia dari RainViewer');
  }

  const liveTime = pastRaw[pastRaw.length - 1].time;

  // Keep up to last 6 past frames (~60 min history) + up to 3 nowcast frames (+30 min)
  const trimmedPast = pastRaw.slice(-7);
  const trimmedNowcast = nowcastRaw.slice(0, 3);

  const frames: RadarFrame[] = [
    ...trimmedPast.map((f, idx) => ({
      time: f.time,
      path: f.path,
      type: 'past' as const,
      isLive: idx === trimmedPast.length - 1,
      offsetMinutes: Math.round((f.time - liveTime) / 60),
    })),
    ...trimmedNowcast.map((f) => ({
      time: f.time,
      path: f.path,
      type: 'nowcast' as const,
      isLive: false,
      offsetMinutes: Math.round((f.time - liveTime) / 60),
    })),
  ];

  const liveIndex = trimmedPast.length - 1;

  return {
    host,
    generated: data.generated,
    liveTime,
    liveIndex,
    frames,
  };
}

export function buildRadarTileUrl(host: string, framePath: string): string {
  return `${host}${framePath}/256/{z}/{x}/{y}/${RAINVIEWER_COLOR_SCHEME}/${RAINVIEWER_TILE_OPTIONS}.png`;
}

export function buildSingleRadarTileUrl(
  host: string,
  framePath: string,
  z: number,
  x: number,
  y: number
): string {
  return `${host}${framePath}/256/${z}/${x}/${y}/${RAINVIEWER_COLOR_SCHEME}/${RAINVIEWER_TILE_OPTIONS}.png`;
}

export function formatWibTime(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  const formatter = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  });
  return `${formatter.format(date).replace('.', ':')} WIB`;
}

export function minutesAgo(unixSeconds: number, nowMs: number = Date.now()): number {
  const diff = Math.floor((nowMs - unixSeconds * 1000) / 60000);
  return Math.max(0, diff);
}
