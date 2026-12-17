import { NextResponse } from 'next/server';
import type { BmkgAlert } from '@/lib/types';

function stripCdata(raw: string): string {
  return raw
    .replace(/^<!\[CDATA\[/, '')
    .replace(/\]\]>$/, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function GET() {
  try {
    const res = await fetch('https://www.bmkg.go.id/alerts/nowcast/id', {
      headers: { 'User-Agent': 'RadarOTW/1.0 (+https://radar-otw.vercel.app)' },
      next: { revalidate: 300 },
    });

    if (!res.ok) {
      return NextResponse.json({ alerts: [], updatedAt: new Date().toISOString() });
    }

    const xml = await res.text();
    const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];

    const alerts: BmkgAlert[] = itemMatches.slice(0, 8).map((itemXml) => {
      const titleMatch = itemXml.match(/<title>([\s\S]*?)<\/title>/i);
      const descMatch = itemXml.match(/<description>([\s\S]*?)<\/description>/i);
      const linkMatch = itemXml.match(/<link>([\s\S]*?)<\/link>/i);
      const pubMatch = itemXml.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);

      return {
        title: titleMatch ? stripCdata(titleMatch[1]) : 'Peringatan Dini Cuaca BMKG',
        description: descMatch ? stripCdata(descMatch[1]) : '',
        link: linkMatch ? stripCdata(linkMatch[1]) : undefined,
        pubDate: pubMatch ? stripCdata(pubMatch[1]) : undefined,
      };
    });

    return NextResponse.json({
      alerts,
      updatedAt: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({ alerts: [], updatedAt: new Date().toISOString() });
  }
}
