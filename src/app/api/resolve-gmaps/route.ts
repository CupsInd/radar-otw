import { NextRequest, NextResponse } from 'next/server';
import { extractCoordsFromText } from '@/lib/routing';

const ALLOWED_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'www.google.com',
  'google.com',
  'maps.google.com',
]);

export async function GET(req: NextRequest) {
  const rawUrl = req.nextUrl.searchParams.get('url');
  if (!rawUrl) {
    return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return NextResponse.json({ error: 'Invalid URL' }, { status: 400 });
  }

  if (!['http:', 'https:'].includes(parsed.protocol) || !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    return NextResponse.json({ error: 'Host not allowed' }, { status: 400 });
  }

  try {
    const res = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; RadarOTW/1.0)',
      },
    });

    const finalUrl = res.url || parsed.toString();
    const coords = extractCoordsFromText(finalUrl);

    // Extract place name from /maps/place/<Place+Name>/
    let label: string | undefined;
    const placeMatch = finalUrl.match(/\/maps\/place\/([^/@?]+)/i);
    if (placeMatch?.[1]) {
      label = decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
    }

    if (coords) {
      return NextResponse.json({
        lat: coords.lat,
        lng: coords.lng,
        label,
        resolvedUrl: finalUrl,
      });
    }

    // Check query param `q` if coordinates weren't directly in the URL
    const finalParsed = new URL(finalUrl);
    const q = finalParsed.searchParams.get('q') || label;

    return NextResponse.json({
      query: q || undefined,
      label,
      resolvedUrl: finalUrl,
    });
  } catch {
    return NextResponse.json({ error: 'Gagal membuka tautan Google Maps' }, { status: 502 });
  }
}
