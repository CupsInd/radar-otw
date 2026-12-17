export interface LatLng {
  lat: number;
  lng: number;
}

export interface RadarFrame {
  time: number; // Unix timestamp in seconds
  path: string; // e.g. /v2/radar/1700000000
  type: 'past' | 'nowcast';
  isLive: boolean;
  offsetMinutes: number; // relative to LIVE frame (<= 0 for past, > 0 for nowcast)
}

export interface RadarTimelineData {
  host: string;
  generated: number;
  liveTime: number;
  liveIndex: number;
  frames: RadarFrame[];
}

export type VerdictLevel = 'clear' | 'drizzle' | 'moderate' | 'heavy';

export interface RouteSegment {
  coords: [number, number][]; // [lat, lng][]
  dbz: number;
  level: VerdictLevel;
  color: string;
}

export interface RouteData {
  origin: LatLng;
  destination: LatLng;
  destinationLabel: string;
  destinationAddress?: string;
  distanceMeters: number;
  durationSeconds: number;
  coordinates: [number, number][]; // [lat, lng][]
}

export interface RouteAnalysis {
  verdict: VerdictLevel;
  headline: string;
  summary: string;
  voiceText: string;
  maxDbz: number;
  rainPercent: number;
  distanceKm: number;
  durationMin: number;
  segments: RouteSegment[];
  sampledFrameTime: number;
  dataSource: 'radar' | 'hybrid';
}

export interface BookmarkItem {
  id: string;
  device_id: string;
  label: string;
  address?: string | null;
  lat: number;
  lng: number;
  hit_count: number;
  is_pinned: boolean;
  last_checked_at: string;
}

export interface BmkgAlert {
  title: string;
  description: string;
  link?: string;
  pubDate?: string;
}

export interface GeocodeResult {
  label: string;
  address: string;
  lat: number;
  lng: number;
}

export interface CurrentWeather {
  tempC: number;
  humidity: number;
  precipitationMm: number;
  windKmh: number;
  weatherCode: number;
  label: string;
  emoji: string;
  isRainy: boolean;
}
