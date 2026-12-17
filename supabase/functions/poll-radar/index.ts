// Supabase Edge Function: poll-radar
// Smart Polling setiap 5 menit (dipanggil pg_cron): hanya menyimpan frame baru saat timestamp radar berubah.
// Deploy: supabase functions deploy poll-radar --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface RainViewerFrame {
  time: number;
  path: string;
}

interface RainViewerResponse {
  version: string;
  generated: number;
  host: string;
  radar: {
    past: RainViewerFrame[];
    nowcast: RainViewerFrame[];
  };
}

Deno.serve(async () => {
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      db: { schema: 'weather' },
    });

    // 1. Ambil metadata frame radar terbaru dari RainViewer (Rp 0)
    const rvRes = await fetch('https://api.rainviewer.com/public/weather-maps.json', {
      headers: { 'User-Agent': 'RadarOTW-SmartPoller/1.0' },
    });
    if (!rvRes.ok) {
      throw new Error(`RainViewer API error: ${rvRes.status}`);
    }
    const rvData = (await rvRes.json()) as RainViewerResponse;
    const pastFrames = rvData.radar?.past ?? [];
    if (pastFrames.length === 0) {
      return new Response(JSON.stringify({ skipped: true, reason: 'No past frames' }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const latestFrame = pastFrames[pastFrames.length - 1];

    // 2. Smart Polling: cek apakah frame_time terbaru sudah pernah tersimpan
    const { data: existing, error: selectErr } = await supabase
      .from('rain_logs')
      .select('id, frame_time')
      .eq('frame_time', latestFrame.time)
      .maybeSingle();

    if (selectErr) {
      throw selectErr;
    }

    if (existing) {
      return new Response(
        JSON.stringify({
          skipped: true,
          reason: 'Radar timestamp unchanged',
          frame_time: latestFrame.time,
        }),
        { headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 3. Ambil ringkasan peringatan dini BMKG Nowcast (opsional, non-blocking)
    let bmkgAlert: string | null = null;
    try {
      const bmkgRes = await fetch('https://www.bmkg.go.id/alerts/nowcast/id', {
        headers: { 'User-Agent': 'RadarOTW-SmartPoller/1.0' },
      });
      if (bmkgRes.ok) {
        const xml = await bmkgRes.text();
        const match = xml.match(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
        if (match?.[1]) {
          bmkgAlert = match[1].trim().slice(0, 300);
        }
      }
    } catch {
      // Abaikan jika BMKG sedang lambat/timeout
    }

    // 4. Simpan frame baru ke weather.rain_logs
    const { error: insertErr } = await supabase.from('rain_logs').insert({
      frame_time: latestFrame.time,
      frame_path: latestFrame.path,
      frame_type: 'past',
      host: rvData.host || 'https://tilecache.rainviewer.com',
      bmkg_alert: bmkgAlert,
      metadata: {
        generated: rvData.generated,
        past_count: pastFrames.length,
        nowcast_count: rvData.radar?.nowcast?.length ?? 0,
      },
    });

    if (insertErr) {
      throw insertErr;
    }

    return new Response(
      JSON.stringify({
        inserted: true,
        frame_time: latestFrame.time,
        frame_path: latestFrame.path,
        bmkg_alert: bmkgAlert,
      }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});
