'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Link2,
  Loader2,
  MapPin,
  Pin,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatWibTime, minutesAgo } from '@/lib/rainviewer';
import { isGoogleMapsLink, searchAddressNominatim } from '@/lib/routing';
import type { BmkgAlert, BookmarkItem, CurrentWeather, GeocodeResult } from '@/lib/types';

interface TopBarProps {
  liveTime: number | null;
  nowMs: number;
  isRefreshingRadar: boolean;
  isRouting: boolean;
  bookmarks: BookmarkItem[];
  bookmarkSource: 'supabase' | 'local';
  bmkgAlerts: BmkgAlert[];
  currentWeather: CurrentWeather | null;
  onRefreshRadar: () => void;
  onSubmitSearchText: (rawInput: string) => void;
  onSelectGeocode: (result: GeocodeResult) => void;
  onSelectBookmark: (bm: BookmarkItem) => void;
  onTogglePinBookmark: (id: string) => void;
  onDeleteBookmark: (id: string) => void;
}

export default function TopBar({
  liveTime,
  nowMs,
  isRefreshingRadar,
  isRouting,
  bookmarks,
  bookmarkSource,
  bmkgAlerts,
  currentWeather,
  onRefreshRadar,
  onSubmitSearchText,
  onSelectGeocode,
  onSelectBookmark,
  onTogglePinBookmark,
  onDeleteBookmark,
}: TopBarProps) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GeocodeResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showBookmarksManager, setShowBookmarksManager] = useState(false);
  const [showBmkgSheet, setShowBmkgSheet] = useState(false);

  const debounceRef = useRef<number | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const looksLikeLink = isGoogleMapsLink(query) || /^-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(query.trim());

  // Close dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Debounced Nominatim autocomplete (skip if user pasted a Google Maps link)
  useEffect(() => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);

    const trimmed = query.trim();
    if (trimmed.length < 3 || looksLikeLink) {
      return;
    }

    debounceRef.current = window.setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await searchAddressNominatim(trimmed);
        setSuggestions(res);
        setShowDropdown(true);
      } catch {
        setSuggestions([]);
      } finally {
        setIsSearching(false);
      }
    }, 380);

    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [query, looksLikeLink]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setShowDropdown(false);
    onSubmitSearchText(trimmed);
  };

  const minsAgo = liveTime ? minutesAgo(liveTime, nowMs) : null;
  const scanLabel = liveTime
    ? `Scan: ${formatWibTime(liveTime)} — ${minsAgo === 0 ? 'baru saja' : `${minsAgo} mnt lalu`}`
    : 'Memuat radar...';

  return (
    <header className="top-hud" ref={wrapperRef}>
      {/* Row 1: Badge "Update Terakhir" (kiri atas) + Live Weather Pill + BMKG Alert Pill */}
      <div className="top-status-row">
        <button
          id="badge-last-scan"
          type="button"
          className="scan-badge"
          onClick={onRefreshRadar}
          title="Klik untuk cek frame radar terbaru"
        >
          <span className={`live-dot ${minsAgo !== null && minsAgo <= 15 ? 'is-fresh' : 'is-stale'}`} />
          <span className="scan-badge-text">{scanLabel}</span>
          <RefreshCw size={12} className={isRefreshingRadar ? 'spin-icon' : ''} />
        </button>

        {currentWeather && (
          <div
            id="badge-current-weather"
            className={`weather-pill ${currentWeather.isRainy ? 'is-rainy' : ''}`}
            title={`Kelembapan ${currentWeather.humidity}% · Angin ${currentWeather.windKmh} km/j`}
          >
            <span>{currentWeather.emoji}</span>
            <strong>{currentWeather.tempC}°C</strong>
            <span>{currentWeather.label}</span>
            {currentWeather.precipitationMm > 0 && (
              <span className="weather-mm">{currentWeather.precipitationMm} mm</span>
            )}
          </div>
        )}

        {bmkgAlerts.length > 0 && (
          <button
            id="btn-bmkg-alerts"
            type="button"
            className="bmkg-pill"
            onClick={() => setShowBmkgSheet((v) => !v)}
          >
            <AlertTriangle size={13} />
            <span>BMKG ({bmkgAlerts.length})</span>
          </button>
        )}
      </div>

      {/* Row 2: Search Bar (Alamat / Paste Link Google Maps) */}
      <form className="search-bar" onSubmit={handleSubmit}>
        <div className="search-icon-wrap">
          {isRouting || isSearching ? (
            <Loader2 size={17} className="spin-icon text-accent" />
          ) : looksLikeLink ? (
            <Link2 size={17} className="text-yellow" />
          ) : (
            <Search size={17} />
          )}
        </div>

        <input
          id="input-destination-search"
          type="text"
          className="search-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim().length >= 3) setShowDropdown(true);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setShowDropdown(true);
          }}
          placeholder="Cari tujuan atau paste link Google Maps..."
          autoComplete="off"
        />

        {query && (
          <button
            type="button"
            className="btn-ghost-icon"
            onClick={() => {
              setQuery('');
              setSuggestions([]);
              setShowDropdown(false);
            }}
            aria-label="Hapus pencarian"
          >
            <X size={16} />
          </button>
        )}

        <button
          id="btn-submit-route"
          type="submit"
          className="search-go-btn"
          disabled={!query.trim() || isRouting}
        >
          {looksLikeLink ? 'Cek Link' : 'Cek'}
        </button>
      </form>

      {/* Autocomplete Dropdown */}
      {showDropdown && suggestions.length > 0 && (
        <ul className="search-dropdown" role="listbox">
          {suggestions.map((item, idx) => (
            <li key={`${item.lat}-${item.lng}-${idx}`}>
              <button
                type="button"
                className="search-dropdown-item"
                onClick={() => {
                  setQuery(item.label);
                  setShowDropdown(false);
                  onSelectGeocode(item);
                }}
              >
                <MapPin size={15} className="dropdown-pin" />
                <div className="dropdown-text">
                  <strong>{item.label}</strong>
                  <span>{item.address}</span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Row 3: Dynamic Bookmarks Chips (Auto-Ranked by hit_count) */}
      <div className="bookmarks-strip">
        <button
          id="btn-manage-bookmarks"
          type="button"
          className={`bm-manage-chip ${showBookmarksManager ? 'is-active' : ''}`}
          onClick={() => setShowBookmarksManager((v) => !v)}
          title={`Kelola Bookmark (${bookmarkSource === 'supabase' ? 'Cloud Sync' : 'Lokal'})`}
        >
          <Bookmark size={13} />
          <span>{bookmarks.length}</span>
        </button>

        {bookmarks.length === 0 ? (
          <span className="bm-empty-hint">
            Tap peta atau cari alamat — tujuan otomatis tersimpan & terurut di sini
          </span>
        ) : (
          <div className="bm-chips-scroll">
            {bookmarks.slice(0, 8).map((bm) => (
              <button
                key={bm.id}
                type="button"
                className={`bm-chip ${bm.is_pinned ? 'is-pinned' : ''}`}
                onClick={() => onSelectBookmark(bm)}
                title={`${bm.label} — dicek ${bm.hit_count}×`}
              >
                {bm.is_pinned && <Pin size={11} className="bm-pin-icon" />}
                <span className="bm-chip-label">{bm.label}</span>
                <span className="bm-chip-hits">×{bm.hit_count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Expandable Bookmarks Manager */}
      {showBookmarksManager && (
        <div className="hud-popover" role="region" aria-label="Kelola Bookmark Tujuan">
          <div className="hud-popover-head">
            <div>
              <strong>Bookmark Dinamis</strong>
              <span className="hud-popover-sub">
                Otomatis urut berdasar frekuensi cek ·{' '}
                {bookmarkSource === 'supabase' ? 'Supabase weather' : 'Mode Lokal'}
              </span>
            </div>
            <button
              type="button"
              className="btn-ghost-icon"
              onClick={() => setShowBookmarksManager(false)}
              aria-label="Tutup"
            >
              <X size={16} />
            </button>
          </div>
          {bookmarks.length === 0 ? (
            <p className="hud-popover-empty">Belum ada tujuan tersimpan.</p>
          ) : (
            <ul className="bm-manager-list">
              {bookmarks.map((bm) => (
                <li key={bm.id} className="bm-manager-row">
                  <button
                    type="button"
                    className="bm-manager-select"
                    onClick={() => {
                      setShowBookmarksManager(false);
                      onSelectBookmark(bm);
                    }}
                  >
                    <strong>{bm.label}</strong>
                    <span>
                      Dicek {bm.hit_count}× {bm.address ? `· ${bm.address}` : ''}
                    </span>
                  </button>
                  <div className="bm-manager-actions">
                    <button
                      type="button"
                      className={`btn-mini-icon ${bm.is_pinned ? 'is-pinned' : ''}`}
                      onClick={() => onTogglePinBookmark(bm.id)}
                      title={bm.is_pinned ? 'Lepas sematan' : 'Sematkan di depan'}
                    >
                      <Pin size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn-mini-icon is-danger"
                      onClick={() => onDeleteBookmark(bm.id)}
                      title="Hapus bookmark"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Expandable BMKG Alerts Sheet */}
      {showBmkgSheet && bmkgAlerts.length > 0 && (
        <div className="hud-popover" role="region" aria-label="Peringatan Dini Cuaca BMKG">
          <div className="hud-popover-head">
            <div>
              <strong>Peringatan Dini BMKG</strong>
              <span className="hud-popover-sub">BMKG Open Data Nowcast (Live)</span>
            </div>
            <button
              type="button"
              className="btn-ghost-icon"
              onClick={() => setShowBmkgSheet(false)}
              aria-label="Tutup"
            >
              <X size={16} />
            </button>
          </div>
          <a
            href="https://stamet-juanda.bmkg.go.id/radar/"
            target="_blank"
            rel="noopener noreferrer"
            className="bmkg-radar-shortcut"
          >
            Buka Radar CMAX BMKG Juanda ↗
          </a>
          <ul className="bmkg-list">
            {bmkgAlerts.map((alert, idx) => (
              <li key={idx} className="bmkg-item">
                <strong>{alert.title}</strong>
                {alert.description && <p>{alert.description.slice(0, 180)}...</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </header>
  );
}
