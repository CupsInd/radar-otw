-- ============================================================================
-- RadarOTW — Isolated Supabase Schema (`weather`)
-- Project: https://iiweqtszqlbzmtxkewdo.supabase.co
-- GUARDRAIL: DILARANG menyentuh / mengubah schema `public` (Inspeksi Konstruksi Pro)
-- ============================================================================

-- 1. Buat schema terpisah `weather`
CREATE SCHEMA IF NOT EXISTS weather;

-- Berikan akses schema ke role PostgREST Supabase
GRANT USAGE ON SCHEMA weather TO anon, authenticated, service_role;

-- 2. Tabel `weather.bookmarks` (Bookmark Dinamis + Auto-Rank by hit_count)
CREATE TABLE IF NOT EXISTS weather.bookmarks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id TEXT NOT NULL DEFAULT 'default',
  label TEXT NOT NULL,
  address TEXT,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 1 CHECK (hit_count >= 0),
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index untuk ranking otomatis (pinned dulu, lalu hit_count tertinggi, lalu terbaru)
CREATE INDEX IF NOT EXISTS idx_weather_bookmarks_rank
  ON weather.bookmarks (device_id, is_pinned DESC, hit_count DESC, last_checked_at DESC);

-- Trigger auto-update updated_at
CREATE OR REPLACE FUNCTION weather.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_weather_bookmarks_updated_at ON weather.bookmarks;
CREATE TRIGGER trg_weather_bookmarks_updated_at
  BEFORE UPDATE ON weather.bookmarks
  FOR EACH ROW
  EXECUTE FUNCTION weather.set_updated_at();

-- 3. Tabel `weather.rain_logs` (Riwayat Frame Radar RainViewer — Smart Polling)
CREATE TABLE IF NOT EXISTS weather.rain_logs (
  id BIGSERIAL PRIMARY KEY,
  frame_time BIGINT NOT NULL UNIQUE, -- Unix timestamp detik dari RainViewer (dedup otomatis)
  frame_path TEXT NOT NULL,          -- Contoh: /v2/radar/1700000000
  frame_type TEXT NOT NULL DEFAULT 'past' CHECK (frame_type IN ('past', 'nowcast')),
  host TEXT NOT NULL DEFAULT 'https://tilecache.rainviewer.com',
  bmkg_alert TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_weather_rain_logs_frame_time
  ON weather.rain_logs (frame_time DESC);

-- 4. Permissions tabel & sequence
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE weather.bookmarks TO anon, authenticated, service_role;
GRANT SELECT ON TABLE weather.rain_logs TO anon, authenticated;
GRANT ALL ON TABLE weather.rain_logs TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA weather TO anon, authenticated, service_role;

-- 5. Row Level Security (RLS)
ALTER TABLE weather.bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE weather.rain_logs ENABLE ROW LEVEL SECURITY;

-- Policy bookmarks: PWA tanpa login wajib, isolasi ringan via device_id
DROP POLICY IF EXISTS "weather_bookmarks_select_all" ON weather.bookmarks;
CREATE POLICY "weather_bookmarks_select_all"
  ON weather.bookmarks FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "weather_bookmarks_insert_all" ON weather.bookmarks;
CREATE POLICY "weather_bookmarks_insert_all"
  ON weather.bookmarks FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "weather_bookmarks_update_all" ON weather.bookmarks;
CREATE POLICY "weather_bookmarks_update_all"
  ON weather.bookmarks FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "weather_bookmarks_delete_all" ON weather.bookmarks;
CREATE POLICY "weather_bookmarks_delete_all"
  ON weather.bookmarks FOR DELETE
  TO anon, authenticated
  USING (true);

-- Policy rain_logs: Publik hanya baca, tulis hanya lewat service_role (Edge Function)
DROP POLICY IF EXISTS "weather_rain_logs_select_all" ON weather.rain_logs;
CREATE POLICY "weather_rain_logs_select_all"
  ON weather.rain_logs FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "weather_rain_logs_service_all" ON weather.rain_logs;
CREATE POLICY "weather_rain_logs_service_all"
  ON weather.rain_logs FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 6. Ekspos schema `weather` di PostgREST (Supabase Data API)
-- CATATAN: Jalankan perintah ini agar supabase-js `.schema('weather')` bisa mengakses tabel.
-- Alternatif lewat Dashboard: Settings -> API -> Exposed schemas -> tambahkan `weather`.
ALTER ROLE authenticator SET pgrst.db_schemas = 'public, storage, graphql_public, weather';
NOTIFY pgrst, 'reload config';

-- 7. Smart Polling Cron (tiap 5 menit via pg_cron + pg_net -> Edge Function `poll-radar`)
-- Prasyarat:
--   a) Aktifkan extension `pg_cron` dan `pg_net` di Dashboard -> Database -> Extensions.
--   b) Deploy Edge Function `supabase/functions/poll-radar/index.ts`.
--   c) Ganti <SUPABASE_SERVICE_ROLE_KEY> jika ingin verifikasi JWT, atau deploy dengan --no-verify-jwt.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Hapus jadwal lama jika ada agar idempotent
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'radar_otw_smart_poll_5m') THEN
    PERFORM cron.unschedule('radar_otw_smart_poll_5m');
  END IF;
END $$;

SELECT cron.schedule(
  'radar_otw_smart_poll_5m',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://iiweqtszqlbzmtxkewdo.supabase.co/functions/v1/poll-radar',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"source": "pg_cron"}'::jsonb
  );
  $$
);

-- 8. Auto-pruning log lama (> 7 hari) tiap tengah malam UTC agar storage tetap Rp 0
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'radar_otw_prune_logs_daily') THEN
    PERFORM cron.unschedule('radar_otw_prune_logs_daily');
  END IF;
END $$;

SELECT cron.schedule(
  'radar_otw_prune_logs_daily',
  '0 0 * * *',
  $$
  DELETE FROM weather.rain_logs
  WHERE fetched_at < NOW() - INTERVAL '7 days';
  $$
);
