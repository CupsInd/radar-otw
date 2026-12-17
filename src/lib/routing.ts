import type { GeocodeResult, LatLng, RouteData } from './types';

/**
 * Extract coordinates directly from raw "lat, lng" or full Google Maps URLs.
 */
export function extractCoordsFromText(input: string): LatLng | null {
  const trimmed = input.trim();

  // 1. Raw "lat, lng" pair (e.g. "-7.2575, 112.7521")
  const rawMatch = trimmed.match(/^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/);
  if (rawMatch) {
    const lat = parseFloat(rawMatch[1]);
    const lng = parseFloat(rawMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // 2. Google Maps !3d<lat>!4d<lng> (most accurate pin location)
  const bangMatch = trimmed.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  if (bangMatch) {
    const lat = parseFloat(bangMatch[1]);
    const lng = parseFloat(bangMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // 3. Google Maps /@lat,lng,zoom
  const atMatch = trimmed.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
  if (atMatch) {
    const lat = parseFloat(atMatch[1]);
    const lng = parseFloat(atMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // 4. Query param q=lat,lng or ll=lat,lng or destination=lat,lng
  const qMatch = trimmed.match(/[?&](?:q|ll|destination|daddr)=(-?\d{1,2}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)/i);
  if (qMatch) {
    const lat = parseFloat(qMatch[1]);
    const lng = parseFloat(qMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  return null;
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return !Number.isNaN(lat) && !Number.isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function extractUrlFromText(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s]+/i);
  return match ? match[0].replace(/[),.;]+$/, '') : null;
}

export function isGoogleMapsLink(input: string): boolean {
  return /(?:maps\.app\.goo\.gl|goo\.gl\/maps|google\.com\/maps|maps\.google\.com)/i.test(input);
}

/**
 * Resolve shortened Google Maps links (maps.app.goo.gl / goo.gl/maps) via server route.
 */
export async function resolveGoogleMapsInput(rawInput: string): Promise<GeocodeResult | null> {
  const directCoords = extractCoordsFromText(rawInput);
  if (directCoords) {
    const rev = await reverseGeocode(directCoords.lat, directCoords.lng);
    return {
      label: rev?.label || `${directCoords.lat.toFixed(4)}, ${directCoords.lng.toFixed(4)}`,
      address: rev?.address || 'Titik dari tautan Google Maps',
      lat: directCoords.lat,
      lng: directCoords.lng,
    };
  }

  const url = extractUrlFromText(rawInput);
  if (url && isGoogleMapsLink(url)) {
    const res = await fetch(`/api/resolve-gmaps?url=${encodeURIComponent(url)}`);
    if (res.ok) {
      const data = (await res.json()) as {
        lat?: number;
        lng?: number;
        label?: string;
        query?: string;
      };
      if (typeof data.lat === 'number' && typeof data.lng === 'number') {
        const rev = await reverseGeocode(data.lat, data.lng);
        return {
          label: data.label || rev?.label || 'Tujuan Google Maps',
          address: rev?.address || data.label || `${data.lat.toFixed(4)}, ${data.lng.toFixed(4)}`,
          lat: data.lat,
          lng: data.lng,
        };
      }
      if (data.query) {
        const results = await searchAddressNominatim(data.query);
        if (results.length > 0) return results[0];
      }
    }
  }

  // Fallback: treat as normal Nominatim search query
  const cleaned = rawInput.replace(/https?:\/\/[^\s]+/gi, '').trim() || rawInput.trim();
  const results = await searchAddressNominatim(cleaned);
  return results[0] ?? null;
}

/**
 * Free Nominatim geocoding (biased to Indonesia).
 */
export async function searchAddressNominatim(query: string): Promise<GeocodeResult[]> {
  if (!query.trim()) return [];
  const params = new URLSearchParams({
    format: 'json',
    q: query.trim(),
    countrycodes: 'id',
    limit: '5',
    addressdetails: '1',
  });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const items = (await res.json()) as Array<{
    display_name: string;
    name?: string;
    lat: string;
    lon: string;
  }>;

  return items.map((item) => {
    const parts = item.display_name.split(',').map((s) => s.trim());
    const label = item.name || parts[0] || item.display_name;
    return {
      label,
      address: parts.slice(0, 3).join(', '),
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
    };
  });
}

export async function reverseGeocode(lat: number, lng: number): Promise<GeocodeResult | null> {
  try {
    const params = new URLSearchParams({
      format: 'json',
      lat: String(lat),
      lon: String(lng),
      zoom: '16',
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { display_name?: string; name?: string };
    if (!data.display_name) return null;
    const parts = data.display_name.split(',').map((s) => s.trim());
    return {
      label: data.name || parts[0] || 'Titik Peta',
      address: parts.slice(0, 3).join(', '),
      lat,
      lng,
    };
  } catch {
    return null;
  }
}

/**
 * Free OSRM driving/riding route with full GeoJSON geometry.
 */
export async function fetchOsrmRoute(
  origin: LatLng,
  destination: LatLng,
  destinationLabel: string,
  destinationAddress?: string
): Promise<RouteData> {
  const url = `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=full&geometries=geojson`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`OSRM routing gagal (${res.status})`);
  }
  const data = (await res.json()) as {
    code: string;
    routes?: Array<{
      distance: number;
      duration: number;
      geometry: { coordinates: [number, number][] };
    }>;
  };

  if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) {
    throw new Error('Rute tidak ditemukan oleh OSRM');
  }

  const best = data.routes[0];
  // OSRM returns [lng, lat]; Leaflet expects [lat, lng]
  const coordinates: [number, number][] = best.geometry.coordinates.map(([lng, lat]) => [lat, lng]);

  return {
    origin,
    destination,
    destinationLabel,
    destinationAddress,
    distanceMeters: best.distance,
    durationSeconds: best.duration,
    coordinates,
  };
}
