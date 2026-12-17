import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  const tileUrl = req.nextUrl.searchParams.get('url');
  if (!tileUrl) {
    return NextResponse.json({ error: 'Missing url' }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(tileUrl);
  } catch {
    return NextResponse.json({ error: 'Invalid url' }, { status: 400 });
  }

  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'tilecache.rainviewer.com' ||
    !parsed.pathname.startsWith('/v2/radar/')
  ) {
    return NextResponse.json({ error: 'Tile host not allowed' }, { status: 403 });
  }

  try {
    const upstream = await fetch(parsed.toString(), {
      headers: { 'User-Agent': 'RadarOTW/1.0' },
    });
    if (!upstream.ok) {
      return new NextResponse(null, { status: upstream.status });
    }
    const buf = await upstream.arrayBuffer();
    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=300',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}
