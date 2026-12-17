import { getWeatherSupabase } from './supabase';
import type { BookmarkItem } from './types';

const LS_BOOKMARKS_KEY = 'radar_otw_bookmarks_v1';
const LS_DEVICE_ID_KEY = 'radar_otw_device_id_v1';

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'default';
  let id = window.localStorage.getItem(LS_DEVICE_ID_KEY);
  if (!id) {
    id = `dev_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    window.localStorage.setItem(LS_DEVICE_ID_KEY, id);
  }
  return id;
}

function sortBookmarks(list: BookmarkItem[]): BookmarkItem[] {
  return [...list].sort((a, b) => {
    if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
    if (a.hit_count !== b.hit_count) return b.hit_count - a.hit_count;
    return new Date(b.last_checked_at).getTime() - new Date(a.last_checked_at).getTime();
  });
}

function readLocalBookmarks(): BookmarkItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LS_BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as BookmarkItem[];
    return sortBookmarks(parsed);
  } catch {
    return [];
  }
}

function writeLocalBookmarks(items: BookmarkItem[]) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(LS_BOOKMARKS_KEY, JSON.stringify(sortBookmarks(items)));
}

function isSameSpot(a: { lat: number; lng: number }, b: { lat: number; lng: number }): boolean {
  return Math.abs(a.lat - b.lat) < 0.0018 && Math.abs(a.lng - b.lng) < 0.0018;
}

export async function loadBookmarks(): Promise<{ items: BookmarkItem[]; source: 'supabase' | 'local' }> {
  const deviceId = getOrCreateDeviceId();
  const sb = getWeatherSupabase();
  if (sb) {
    try {
      const { data, error } = await sb
        .from('bookmarks')
        .select('*')
        .eq('device_id', deviceId)
        .order('is_pinned', { ascending: false })
        .order('hit_count', { ascending: false })
        .order('last_checked_at', { ascending: false })
        .limit(25);

      if (!error && Array.isArray(data)) {
        const items = sortBookmarks(data as BookmarkItem[]);
        writeLocalBookmarks(items);
        return { items, source: 'supabase' };
      }
    } catch {
      // Fallback gracefully to localStorage
    }
  }
  return { items: readLocalBookmarks(), source: 'local' };
}

/**
 * Record a destination check: increments hit_count if nearby bookmark exists, else creates one.
 */
export async function recordDestinationHit(params: {
  label: string;
  address?: string;
  lat: number;
  lng: number;
  pin?: boolean;
}): Promise<BookmarkItem[]> {
  const deviceId = getOrCreateDeviceId();
  const nowIso = new Date().toISOString();
  const existing = readLocalBookmarks();
  const match = existing.find((b) => isSameSpot(b, params));
  const sb = getWeatherSupabase();

  if (match) {
    const updated: BookmarkItem = {
      ...match,
      label: params.label || match.label,
      address: params.address ?? match.address,
      hit_count: match.hit_count + 1,
      is_pinned: params.pin ? true : match.is_pinned,
      last_checked_at: nowIso,
    };
    const next = sortBookmarks(existing.map((b) => (b.id === match.id ? updated : b)));
    writeLocalBookmarks(next);

    if (sb) {
      await sb
        .from('bookmarks')
        .update({
          label: updated.label,
          address: updated.address,
          hit_count: updated.hit_count,
          is_pinned: updated.is_pinned,
          last_checked_at: nowIso,
        })
        .eq('id', match.id)
        .then(() => undefined, () => undefined);
    }
    return next;
  }

  const newItem: BookmarkItem = {
    id: crypto.randomUUID ? crypto.randomUUID() : `bm_${Date.now()}`,
    device_id: deviceId,
    label: params.label,
    address: params.address ?? null,
    lat: params.lat,
    lng: params.lng,
    hit_count: 1,
    is_pinned: Boolean(params.pin),
    last_checked_at: nowIso,
  };

  const next = sortBookmarks([newItem, ...existing]);
  writeLocalBookmarks(next);

  if (sb) {
    const { data, error } = await sb
      .from('bookmarks')
      .insert({
        id: newItem.id,
        device_id: newItem.device_id,
        label: newItem.label,
        address: newItem.address,
        lat: newItem.lat,
        lng: newItem.lng,
        hit_count: newItem.hit_count,
        is_pinned: newItem.is_pinned,
        last_checked_at: newItem.last_checked_at,
      })
      .select()
      .maybeSingle();

    if (!error && data) {
      const synced = sortBookmarks(next.map((b) => (b.id === newItem.id ? (data as BookmarkItem) : b)));
      writeLocalBookmarks(synced);
      return synced;
    }
  }

  return next;
}

export async function toggleBookmarkPin(id: string): Promise<BookmarkItem[]> {
  const existing = readLocalBookmarks();
  const target = existing.find((b) => b.id === id);
  if (!target) return existing;

  const nextPinned = !target.is_pinned;
  const next = sortBookmarks(
    existing.map((b) => (b.id === id ? { ...b, is_pinned: nextPinned } : b))
  );
  writeLocalBookmarks(next);

  const sb = getWeatherSupabase();
  if (sb) {
    await sb
      .from('bookmarks')
      .update({ is_pinned: nextPinned })
      .eq('id', id)
      .then(() => undefined, () => undefined);
  }
  return next;
}

export async function deleteBookmark(id: string): Promise<BookmarkItem[]> {
  const existing = readLocalBookmarks();
  const next = existing.filter((b) => b.id !== id);
  writeLocalBookmarks(next);

  const sb = getWeatherSupabase();
  if (sb) {
    await sb
      .from('bookmarks')
      .delete()
      .eq('id', id)
      .then(() => undefined, () => undefined);
  }
  return next;
}
