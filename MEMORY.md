# MEMORY.md — RadarOTW (Asisten Cuaca & Rute Perjalanan PWA)

Dokumen ini adalah *Single Source of Context* untuk proyek **RadarOTW**.

---

## 1. Ringkasan Proyek & Status Fase 1
- **Nama Aplikasi**: RadarOTW — Asisten Cuaca & Rute Perjalanan (Mobile-First PWA, Dark Mode).
- **Repository GitHub**: `https://github.com/CupsInd/radar-otw` (branch `main`).
- **Vercel Project**: `radar-otw` (`prj_Zj8uHTInzBxSEOfg1HbZeMZLCpwp`, Team `CupsInd` / `team_sSs5abvAX79sAYDSwoCeOMj6`).
- **Vercel Production URL**: `https://radar-otw.vercel.app`
- **Google Drive Folder**: `RadarOTW` (`https://drive.google.com/drive/folders/1i-hwx37vgHy8wEZRUJsvgT_OYl3s-4ca`).
- **Stack**: Next.js 16 (App Router + TypeScript), Vanilla CSS (Dark Glassmorphism ala Windy.com), Leaflet + OpenStreetMap Dark Filter (tanpa API key), Lucide Icons, Supabase JS (`schema: 'weather'`).
- **Biaya Operasional**: **Rp 0 / Free-Tier Only** (RainViewer API `maxNativeZoom: 7`, BMKG Open Data Nowcast, OSRM, Nominatim, OpenStreetMap Dark, Web Speech API `id-ID`, Supabase Free Tier, Vercel Hobby).
- **Status Fase 1**:
  - [x] Inisialisasi Next.js App Router + TypeScript + PWA (`manifest.json`, `sw.js`, ikon `192x192` & `512x512`, Web Share Target `/share-target`).
  - [x] Skema Database Supabase terisolasi `weather` di `iiweqtszqlbzmtxkewdo` (`weather.bookmarks`, `weather.rain_logs`, RLS, PostgREST exposed, `pg_cron` + `pg_net` aktif, terverifikasi `200 OK` live).
  - [x] Aplikasi web lengkap: Peta terpadu Dark Mode, RainViewer LIVE + Nowcast +30 mnt, Timeline Slider gaya Windy.com (Play/Pause, kapsul kuning mengambang, titik LIVE, legenda dBZ tipis), Badge `Scan: HH:MM WIB — X mnt lalu` + auto-refresh tiap 1 menit, Bookmark dinamis (`hit_count` auto-rank + pin/hapus), 3 cara cek rute baru (ketik alamat/paste link Google Maps, tap/tahan peta → "Cek Jalur ke Sini", Web Share Target PWA), RGBA → dBZ pixel reader, Verdict Card + rute berwarna per segmen + Voice Briefing `id-ID`.
  - [x] Push source code ke GitHub (`https://github.com/CupsInd/radar-otw`).
  - [x] Proyek Vercel `radar-otw` dibuat + Environment Variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`) terpasang untuk Production, Preview, dan Development.
  - [x] **Production Deploy LIVE & Terverifikasi `HTTP 200 OK`** di `https://radar-otw.vercel.app` (Deployment `dpl_FnEd34FB68wtJcyTRBUon7XFiNtL`, commit `3047e6f`).
  - [ ] (Opsional) Hubungkan Vercel GitHub App di `https://vercel.com/cups-ind/radar-otw/settings/git` agar setiap `git push` otomatis auto-deploy.
  - [ ] (Opsional) Deploy Edge Function `supabase/functions/poll-radar/index.ts` untuk smart polling histori 24/7.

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

## 3. Struktur Folder (`CupsInd/radar-otw`)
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

## 4. Langkah Akhir untuk Live 100%
1. **Trigger Auto-Deploy Vercel (1 klik):**
   - Buka **Vercel Dashboard → `radar-otw` → Settings → Git → Connect Git Repository → pilih `CupsInd/radar-otw`** (atau jalankan `vercel link --project radar-otw --yes && vercel --prod` dari AGY lokal).
   - Setiap `git push` ke `CupsInd/radar-otw` selanjutnya akan langsung auto-deploy ke `https://radar-otw.vercel.app`.
2. **Opsional — Smart Polling 24/7 Edge Function:**
   - Jalankan di lokal: `supabase functions deploy poll-radar --no-verify-jwt --project-ref iiweqtszqlbzmtxkewdo`.
