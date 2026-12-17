import { NextRequest, NextResponse } from 'next/server';

/**
 * Web Share Target PWA Route Handler.
 * Receives shared locations/links from Google Maps or WhatsApp and redirects to /?shared=...
 */
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const combined = [
    searchParams.get('url'),
    searchParams.get('text'),
    searchParams.get('title'),
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' ')
    .trim();

  const target = new URL('/', req.url);
  if (combined) {
    target.searchParams.set('shared', combined);
  }
  return NextResponse.redirect(target);
}
