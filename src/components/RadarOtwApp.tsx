'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import TopBar from './TopBar';
import VerdictCard from './VerdictCard';
import WindyTimeline from './WindyTimeline';
import {
  deleteBookmark,
  loadBookmarks,
  recordDestinationHit,
  toggleBookmarkPin,
} from '@/lib/bookmarks';
import { analyzeRouteWeather } from '@/lib/dbz';
import { fetchRadarTimeline } from '@/lib/rainviewer';
import { fetchOsrmRoute, resolveGoogleMapsInput } from '@/lib/routing';
import { fetchCurrentWeather } from '@/lib/weather';
import type {
  BmkgAlert,
  BookmarkItem,
  CurrentWeather,
  GeocodeResult,
  LatLng,
  RadarTimelineData,
  RouteAnalysis,
  RouteData,
} from '@/lib/types';

// Leaflet depends on window/document, so load strictly client-side
const RadarMap = dynamic(() => import('./RadarMap'), {
  ssr: false,
  loading: () => (
    <div className="map-loading-screen">
      <span>Memuat peta gelap RadarOTW...</span>
    </div>
  ),
});

// Default fallback coordinate (Surabaya / Indonesia) if GPS permission is denied
const DEFAULT_ORIGIN: LatLng = { lat: -7.2575, lng: 112.7521 };

export default function RadarOtwApp() {
  const searchParams = useSearchParams();

  const [origin, setOrigin] = useState<LatLng>(DEFAULT_ORIGIN);
  const [isLocating, setIsLocating] = useState(false);

  const [timeline, setTimeline] = useState<RadarTimelineData | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isRefreshingRadar, setIsRefreshingRadar] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [route, setRoute] = useState<RouteData | null>(null);
  const [analysis, setAnalysis] = useState<RouteAnalysis | null>(null);
  const [isRouting, setIsRouting] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [bookmarkSource, setBookmarkSource] = useState<'supabase' | 'local'>('local');
  const [bmkgAlerts, setBmkgAlerts] = useState<BmkgAlert[]>([]);
  const [currentWeather, setCurrentWeather] = useState<CurrentWeather | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const lastLiveTimeRef = useRef<number | null>(null);
  const handledShareRef = useRef<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3400);
    return () => window.clearTimeout(t);
  }, [toast]);

  // 1. Register PWA Service Worker
  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, []);

  // 2. Geolocation on mount
  const requestLocate = useCallback(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) return;
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOrigin({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setIsLocating(false);
      },
      () => {
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOrigin({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => undefined,
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  }, []);

  // 3. Load RainViewer timeline + auto-refresh check every 1 minute
  const refreshRadar = useCallback(async (silent = false) => {
    if (!silent) setIsRefreshingRadar(true);
    try {
      const next = await fetchRadarTimeline();
      const prevLive = lastLiveTimeRef.current;
      lastLiveTimeRef.current = next.liveTime;

      setTimeline(next);
      // On first load or when user was on LIVE and a new frame arrives, snap to LIVE
      setActiveIndex((curr) => {
        if (prevLive === null) return next.liveIndex;
        if (prevLive !== next.liveTime) return next.liveIndex;
        return Math.min(curr, next.frames.length - 1);
      });

      if (prevLive !== null && prevLive !== next.liveTime) {
        showToast('Frame radar baru tersedia!');
      }
    } catch {
      if (!silent) showToast('Gagal memuat radar RainViewer. Coba lagi.');
    } finally {
      setIsRefreshingRadar(false);
    }
  }, [showToast]);

  useEffect(() => {
    let active = true;
    const initialTimer = window.setTimeout(() => {
      if (active) void refreshRadar(true);
    }, 0);

    const pollInterval = window.setInterval(() => {
      void refreshRadar(true);
    }, 60_000); // Auto-refresh cek frame baru tiap 1 menit

    const clockInterval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);

    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(pollInterval);
      window.clearInterval(clockInterval);
    };
  }, [refreshRadar]);

  // 4. Load Bookmarks (Supabase weather.bookmarks with localStorage fallback) & BMKG Alerts
  useEffect(() => {
    void loadBookmarks().then(({ items, source }) => {
      setBookmarks(items);
      setBookmarkSource(source);
    });

    fetch('/api/bmkg')
      .then((r) => (r.ok ? r.json() : { alerts: [] }))
      .then((data: { alerts?: BmkgAlert[] }) => {
        if (Array.isArray(data.alerts)) setBmkgAlerts(data.alerts);
      })
      .catch(() => undefined);
  }, []);

  // 4b. Fetch live current weather (Open-Meteo, Rp 0) for current origin
  useEffect(() => {
    let active = true;
    void fetchCurrentWeather(origin).then((w) => {
      if (active && w) setCurrentWeather(w);
    });
    return () => {
      active = false;
    };
  }, [origin]);

  // 5. Timeline Play/Pause animation loop
  useEffect(() => {
    if (!isPlaying || !timeline || timeline.frames.length < 2) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % timeline.frames.length);
    }, 750);
    return () => window.clearInterval(timer);
  }, [isPlaying, timeline]);

  const activeFrame = useMemo(() => {
    if (!timeline || timeline.frames.length === 0) return null;
    return timeline.frames[Math.min(activeIndex, timeline.frames.length - 1)] ?? null;
  }, [timeline, activeIndex]);

  // 6. Re-analyze route RGBA -> dBZ whenever route OR active radar frame changes
  useEffect(() => {
    if (!route || !timeline || !activeFrame) {
      return;
    }

    let cancelled = false;
    const run = async () => {
      setIsAnalyzing(true);
      try {
        const result = await analyzeRouteWeather(route, timeline.host, activeFrame);
        if (!cancelled) setAnalysis(result);
      } catch {
        if (!cancelled) setAnalysis(null);
      } finally {
        if (!cancelled) setIsAnalyzing(false);
      }
    };

    const timer = window.setTimeout(() => {
      void run();
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [route, timeline, activeFrame]);

  // 7. Route checking helper (shared across Search, Google Maps Link, Map Tap, Bookmarks, Share Target)
  const checkRouteToDestination = useCallback(
    async (dest: { lat: number; lng: number; label: string; address?: string }) => {
      setIsRouting(true);
      setIsPlaying(false);
      try {
        const routeData = await fetchOsrmRoute(
          origin,
          { lat: dest.lat, lng: dest.lng },
          dest.label,
          dest.address
        );
        setRoute(routeData);

        // Auto-rank bookmark by hit_count
        const updated = await recordDestinationHit({
          label: dest.label,
          address: dest.address,
          lat: dest.lat,
          lng: dest.lng,
        });
        setBookmarks(updated);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal menghitung rute OSRM');
      } finally {
        setIsRouting(false);
      }
    },
    [origin, showToast]
  );

  const handleSubmitSearchText = useCallback(
    async (rawInput: string) => {
      setIsRouting(true);
      try {
        const resolved = await resolveGoogleMapsInput(rawInput);
        if (!resolved) {
          showToast('Alamat atau link Google Maps tidak ditemukan.');
          setIsRouting(false);
          return;
        }
        await checkRouteToDestination(resolved);
      } catch {
        showToast('Gagal memproses tujuan.');
        setIsRouting(false);
      }
    },
    [checkRouteToDestination, showToast]
  );

  // 8. Handle PWA Web Share Target (?shared=...)
  useEffect(() => {
    const shared = searchParams.get('shared');
    if (!shared || handledShareRef.current === shared) return;
    handledShareRef.current = shared;
    showToast('Menerima lokasi dari Share Target...');
    void handleSubmitSearchText(shared);
  }, [searchParams, handleSubmitSearchText, showToast]);

  const matchedBookmark = useMemo(() => {
    if (!route) return null;
    return (
      bookmarks.find(
        (b) =>
          Math.abs(b.lat - route.destination.lat) < 0.0018 &&
          Math.abs(b.lng - route.destination.lng) < 0.0018
      ) ?? null
    );
  }, [route, bookmarks]);

  const handleToggleSaveCurrent = async () => {
    if (!route) return;
    if (matchedBookmark) {
      const updated = await toggleBookmarkPin(matchedBookmark.id);
      setBookmarks(updated);
      showToast(matchedBookmark.is_pinned ? 'Sematan tujuan dilepas' : 'Tujuan disimpan & disematkan');
    } else {
      const updated = await recordDestinationHit({
        label: route.destinationLabel,
        address: route.destinationAddress,
        lat: route.destination.lat,
        lng: route.destination.lng,
        pin: true,
      });
      setBookmarks(updated);
      showToast('Tujuan disimpan ke bookmark');
    }
  };

  const handleTogglePin = async (id: string) => {
    const updated = await toggleBookmarkPin(id);
    setBookmarks(updated);
  };

  const handleDeleteBookmark = async (id: string) => {
    const updated = await deleteBookmark(id);
    setBookmarks(updated);
    showToast('Bookmark dihapus');
  };

  return (
    <main className="app-viewport">
      <h1 className="sr-only">RadarOTW — Asisten Cuaca & Rute Perjalanan</h1>

      {/* Unified Fullscreen Radar + Route Map */}
      <RadarMap
        origin={origin}
        radarHost={timeline?.host ?? ''}
        activeFrame={activeFrame}
        route={route}
        analysis={analysis}
        isLocating={isLocating}
        onRequestLocate={requestLocate}
        onSelectMapDestination={(dest) => void checkRouteToDestination(dest)}
      />

      {/* Top HUD: Update Terakhir Badge + Live Weather + Search/Gmaps Link + Dynamic Bookmarks */}
      <TopBar
        liveTime={timeline?.liveTime ?? null}
        nowMs={nowMs}
        isRefreshingRadar={isRefreshingRadar}
        isRouting={isRouting}
        bookmarks={bookmarks}
        bookmarkSource={bookmarkSource}
        bmkgAlerts={bmkgAlerts}
        currentWeather={currentWeather}
        onRefreshRadar={() => {
          void refreshRadar(false);
          void fetchCurrentWeather(origin).then((w) => {
            if (w) setCurrentWeather(w);
          });
        }}
        onSubmitSearchText={(text) => void handleSubmitSearchText(text)}
        onSelectGeocode={(res: GeocodeResult) => void checkRouteToDestination(res)}
        onSelectBookmark={(bm) =>
          void checkRouteToDestination({
            lat: bm.lat,
            lng: bm.lng,
            label: bm.label,
            address: bm.address ?? undefined,
          })
        }
        onTogglePinBookmark={(id) => void handleTogglePin(id)}
        onDeleteBookmark={(id) => void handleDeleteBookmark(id)}
      />

      {/* Toast feedback */}
      {toast && (
        <div className="toast-pill" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {/* Bottom Stack: Verdict Card (when route active) + Windy Timeline Slider */}
      <div className="bottom-hud">
        {route && (
          <VerdictCard
            route={route}
            analysis={analysis}
            isAnalyzing={isAnalyzing}
            matchedBookmark={matchedBookmark}
            onToggleSaveBookmark={() => void handleToggleSaveCurrent()}
            onCloseRoute={() => {
              setRoute(null);
              setAnalysis(null);
            }}
          />
        )}

        <WindyTimeline
          frames={timeline?.frames ?? []}
          activeIndex={activeIndex}
          liveIndex={timeline?.liveIndex ?? 0}
          isPlaying={isPlaying}
          onChangeIndex={(idx) => {
            setIsPlaying(false);
            setActiveIndex(idx);
          }}
          onTogglePlay={() => setIsPlaying((p) => !p)}
        />
      </div>
    </main>
  );
}
