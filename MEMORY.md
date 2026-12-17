# MEMORY.md — RadarOTW (Asisten Cuaca & Rute Perjalanan PWA)

Dokumen ini adalah *Single Source of Context* untuk proyek **RadarOTW**.

---

## 1. Ringkasan Proyek & Status Fase 1
- **Nama Aplikasi**: RadarOTW — Asisten Cuaca & Rute Perjalanan (Mobile-First PWA, Dark Mode).
- **Stack**: Next.js 16 (App Router + TypeScript), Vanilla CSS (Dark Glassmorphism ala Windy.com), Leaflet + CartoDB Dark Matter, Lucide Icons, Supabase JS (`schema: 'weather'`).
- **Biaya Operasional**: **Rp 0 / Free-Tier Only** (RainViewer API, BMKG Open Data Nowcast, OSRM, Nominatim, CartoDB Dark, Web Speech API `id-ID`, Supabase Free Tier, Vercel Hobby).
- **Status Fase 1**:
  - [x] Inisialisasi Next.js App Router + TypeScript + PWA (`manifest.json`, `sw.js`, ikon `192x192` & `512x512`, Web Share Target `/share-target`).
  - [x] Skema Database Supabase terisolasi `weather` (`supabase/weather_schema.sql`) + Edge Function smart polling (`supabase/functions/poll-radar/index.ts`).
  - [x] Aplikasi web lengkap: Peta terpadu Dark Mode, RainViewer LIVE + Nowcast +30 mnt, Timeline Slider gaya Windy.com (Play/Pause, kapsul kuning mengambang, titik LIVE, legenda dBZ tipis), Badge `Scan: HH:MM WIB — X mnt lalu` + auto-refresh tiap 1 menit, Bookmark dinamis (`hit_count` auto-rank + pin/hapus), 3 cara cek rute baru (ketik alamat/paste link Google Maps, tap/tahan peta → "Cek Jalur ke Sini", Web Share Target PWA), RGBA → dBZ pixel reader, Verdict Card + rute berwarna per segmen + Voice Briefing `id-ID`.
  - [ ] Eksekusi SQL `supabase/weather_schema.sql` & deploy Edge Function `poll-radar` di Supabase `iiweqtszqlbzmtxkewdo` (butuh akses Supabase Dashboard / CLI token).
  - [ ] Deploy Production ke Vercel & set env `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` (menunggu `VERCEL_TOKEN` & `NEXT_PUBLIC_SUPABASE_ANON_KEY`).

---

## 2. Guardrails Arsitektur Wajib
1. **Isolasi Supabase**:
   - Project URL: `https://iiweqtszqlbzmtxkewdo.supabase.co`
   - **WAJIB** menggunakan schema `weather` (`createClient(url, key, { db: { schema: 'weather' } })`).
   - **DILARANG** menyentuh atau mengubah schema `public` (milik *Inspeksi Konstruksi Pro*).
2. **Rp 0 / Tanpa Vision AI & Tanpa Google Maps API Berbayar**:
   - Intensitas hujan dibaca langsung secara deterministik dari piksel PNG radar RainViewer (`RGBA → HSV → dBZ`) di offscreen `<canvas>`.
   - Shortlink Google Maps (`maps.app.goo.gl`) di-resolve lewat `/api/resolve-gmaps` (HTTP redirect server-side, gratis).

---

## 3. Struktur Folder (`/home/antigravity/radar-otw`)
```text
radar-otw/
├── MEMORY.md
├── .env.example
├── public/
│   ├── manifest.json                 # PWA manifest + Web Share Target (/share-target)
│   ├── sw.js                         # Service Worker ringan (offline shell, tidak cache tile radar)
│   └── icons/                        # icon-192.png, icon-512.png, apple-touch-icon.png
├── supabase/
│   ├── weather_schema.sql            # Schema `weather`, tabel `bookmarks` & `rain_logs`, RLS, pg_cron 5 mnt
│   └── functions/poll-radar/
│       └── index.ts                  # Edge Function smart polling (simpan hanya jika frame_time berubah)
└── src/
    ├── app/
    │   ├── layout.tsx                # Metadata PWA, dark viewport, Plus Jakarta Sans + JetBrains Mono
    │   ├── page.tsx                  # Entry point SSR + Suspense
    │   ├── globals.css               # Design system Windy-style Dark Glassmorphism
    │   ├── share-target/route.ts     # Handler Web Share Target PWA (dari Google Maps / WA)
    │   └── api/
    │       ├── bmkg/route.ts         # Fetch & parse peringatan dini BMKG Nowcast (cache 5 mnt)
    │       ├── resolve-gmaps/route.ts# Follow redirect shortlink Google Maps -> koordinat
    │       └── radar-tile/route.ts   # Proxy CORS fallback khusus tilecache.rainviewer.com
    ├── components/
    │   ├── RadarOtwApp.tsx           # Orchestrator utama (GPS, auto-refresh 1 mnt, routing, dBZ)
    │   ├── RadarMap.tsx              # Leaflet + CartoDB Dark + RainViewer + segmen rute + tap pin
    │   ├── TopBar.tsx                # Badge Update Terakhir, BMKG pill, Search/Gmaps bar, Bookmarks
    │   ├── VerdictCard.tsx           # Kesimpulan cepat + tombol Simpan + Voice Briefing (id-ID)
    │   └── WindyTimeline.tsx         # Slider Windy.com (Play/Pause, kapsul kuning, LIVE, bar dBZ)
    └── lib/
        ├── types.ts                  # TypeScript interfaces
        ├── supabase.ts               # Supabase client terisolasi ke schema `weather`
        ├── rainviewer.ts             # RainViewer weather-maps.json & format waktu WIB
        ├── dbz.ts                    # Pembaca piksel RGBA -> dBZ & segmentasi warna rute
        ├── routing.ts                # OSRM routing, Nominatim geocoding, parser link Google Maps
        └── bookmarks.ts              # Bookmark dinamis (Supabase `weather.bookmarks` + fallback localStorage)
```

---

## 4. Langkah Lanjut (Manual / Setelah Kredensial Tersedia)
1. **Supabase (`weather` schema)**:
   - Buka SQL Editor di `https://supabase.com/dashboard/project/iiweqtszqlbzmtxkewdo/sql`.
   - Jalankan seluruh isi `supabase/weather_schema.sql` (membuat schema `weather`, tabel `bookmarks` & `rain_logs`, RLS, ekspos schema ke PostgREST, dan jadwal `pg_cron` 5 menit).
   - Deploy Edge Function smart polling: `supabase functions deploy poll-radar --no-verify-jwt --project-ref iiweqtszqlbzmtxkewdo`.
2. **Vercel Deployment**:
   - Set environment variables:
     - `NEXT_PUBLIC_SUPABASE_URL=https://iiweqtszqlbzmtxkewdo.supabase.co`
     - `NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon_key>`
   - Deploy ke proyek `radar-otw` (`vercel --prod`).
