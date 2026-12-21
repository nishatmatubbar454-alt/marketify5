import { useEffect, useState } from 'react';
import {
  increment
} from 'firebase/firestore';
import { ref as rtdbRef, onValue as rtdbOnValue, query as rtdbQuery, orderByKey, limitToLast } from 'firebase/database';
import {
  primaryRealtimeDb,
  RTDB_ENDPOINTS,
  fetchRtdbJson,
  fetchVideoByIdAcrossFirebases,
  dualRtdbSet,
  dualRtdbSetFast,
  dualFirestoreSetDoc
} from '../lib/firebase';
import type { Video, VideoStatus } from '../types';
import { INITIAL_VIDEOS } from '../data/initialVideos';
import { purgeLegacyVideoStorage } from '../utils/idbCache';
import { isPermanentlyLocked } from '../utils/security';

const LOCAL_VIDEOS_KEY = 'mk-local-videos';
const VIDEOS_EVENT = 'marketify-videos-updated';

function emitVideosUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(VIDEOS_EVENT));
  }
}

export function isValidVideo(v: any): boolean {
  if (!v || typeof v !== 'object') return false;
  if (typeof v.id !== 'string' || !v.id.trim()) return false;
  const hasEmbed = typeof v.embedUrl === 'string' && v.embedUrl.trim().length > 0;
  const hasWebsite =
    (typeof v.websiteUrl === 'string' && v.websiteUrl.trim().length > 0) ||
    (typeof v.targetUrl === 'string' && v.targetUrl.trim().length > 0);
  return hasEmbed || hasWebsite;
}

// Active-RAM-only cache: zero heavy dumps in localStorage or IndexedDB
let inMemoryVideosCache: Video[] | null = null;

if (typeof window !== 'undefined') {
  purgeLegacyVideoStorage();
  try {
    localStorage.removeItem(LOCAL_VIDEOS_KEY);
  } catch {}
}

function getLocalVideos(): Video[] {
  if (inMemoryVideosCache && inMemoryVideosCache.length > 0) {
    return inMemoryVideosCache.filter(isValidVideo);
  }
  return [];
}

function saveLocalVideos(list: Video[]) {
  const filtered = list.filter(isValidVideo);
  inMemoryVideosCache = filtered;
}

function mapVideo(id: string, data: Record<string, unknown>): Video | null {
  const embedUrl = (data.embedUrl as string) || '';
  const websiteUrl = (data.websiteUrl as string) || (data.targetUrl as string) || '';

  if (!embedUrl.trim() && !websiteUrl.trim()) {
    return null;
  }

  return {
    id,
    thumbnailUrl: (data.thumbnailUrl as string) || '',
    embedUrl: embedUrl.trim(),
    websiteUrl: websiteUrl.trim(),
    title: (data.title as string) || 'Untitled video',
    sourceName: (data.sourceName as string) || 'Marketify',
    duration: (data.duration as string) || '',
    status: (data.status as Video['status']) || 'active',
    views: typeof data.views === 'number' ? (data.views as number) : 0,
    likes: typeof data.likes === 'number' ? (data.likes as number) : 0,
    commentsCount: typeof data.commentsCount === 'number' ? (data.commentsCount as number) : 0,
    createdAt: (data.createdAt as number) || (data.updatedAt as number) || 0,
    updatedAt: (data.updatedAt as number) || (data.createdAt as number) || 0,
    deletedAt: typeof data.deletedAt === 'number' ? data.deletedAt : undefined
  };
}

function mergeVideos(base: Video[], incoming: Video[]): Video[] {
  const map = new Map<string, Video>();
  for (const v of base) {
    if (isValidVideo(v)) {
      map.set(v.id, v);
    }
  }
  for (const v of incoming) {
    if (!isValidVideo(v)) continue;
    const prev = map.get(v.id);
    if (!prev) {
      map.set(v.id, v);
    } else {
      const prevTime = prev.updatedAt || prev.createdAt || 0;
      const nextTime = v.updatedAt || v.createdAt || 0;
      if (nextTime >= prevTime) {
        map.set(v.id, {
          ...prev,
          ...v,
          thumbnailUrl: v.thumbnailUrl || prev.thumbnailUrl || '',
          embedUrl: v.embedUrl || prev.embedUrl || '',
          websiteUrl: v.websiteUrl || prev.websiteUrl || '',
          views: Math.max(prev.views || 0, v.views || 0),
          likes: Math.max(prev.likes || 0, v.likes || 0)
        });
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function parseVideoMap(val: unknown): Video[] {
  if (!val || typeof val !== 'object') return [];
  return Object.entries(val as Record<string, unknown>)
    .filter(([k, v]) => v && typeof v === 'object' && !/^\d+$/.test(k))
    .map(([k, v]) => mapVideo(k, v as Record<string, unknown>))
    .filter((v: Video | null): v is Video => v !== null && isValidVideo(v));
}

function areVideosEqual(a: Video[], b: Video[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].id !== b[i].id ||
      a[i].updatedAt !== b[i].updatedAt ||
      a[i].status !== b[i].status ||
      a[i].views !== b[i].views ||
      a[i].likes !== b[i].likes
    ) {
      return false;
    }
  }
  return true;
}

// Global in-memory singleton for instant 0ms RAM access (no disk/IDB bloat)
let sharedVideos: Video[] = getLocalVideos();
const videoSubscribers = new Set<(videos: Video[]) => void>();
let isVideosInitialized = false;
let activeLightSync: Promise<boolean> | null = null;
let activeFullSync: Promise<boolean> | null = null;
let fullCatalogLoaded = false;
let serverLiteLoaded = false;
let serverApiChecked = false;
let serverApiCheckPromise: Promise<void> | null = null;
const knownInvalidIds = new Set<string>();

function notifyVideoSubscribers() {
  videoSubscribers.forEach((fn) => fn(sharedVideos));
}

function applyMergedVideos(incoming: Video[]): boolean {
  if (incoming.length === 0) return false;
  const merged = mergeVideos(sharedVideos, incoming);
  if (!areVideosEqual(sharedVideos, merged)) {
    sharedVideos = merged;
    saveLocalVideos(merged);
    notifyVideoSubscribers();
    return true;
  }
  return false;
}

async function fetchRtdbWithFailover(path: string, timeoutMs = 15000): Promise<Record<string, unknown> | null> {
  const startIdx = Math.floor(Math.random() * RTDB_ENDPOINTS.length);
  for (let i = 0; i < RTDB_ENDPOINTS.length; i++) {
    const ep = RTDB_ENDPOINTS[(startIdx + i) % RTDB_ENDPOINTS.length];
    const data = await fetchRtdbJson<Record<string, unknown>>(ep, path, timeoutMs);
    if (data && typeof data === 'object') {
      return data;
    }
  }
  return null;
}

/**
 * Full catalog loader with automatic RTDB failover and chunk verification.
 * Runs automatically on static/Cloudflare deployments after first paint so User Panel
 * always displays every active video from Firebase just like Admin Panel.
 */
export async function ensureFullCatalogLoaded(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (serverApiCheckPromise) {
    await serverApiCheckPromise.catch(() => {});
  }
  if (activeLightSync) {
    await activeLightSync.catch(() => {});
  }
  if (fullCatalogLoaded || serverLiteLoaded) return false;
  if (activeFullSync) return activeFullSync;

  activeFullSync = (async () => {
    let updated = false;
    try {
      // Check all keys via lightweight shallow query (~60 KB) across RTDBs
      const shallowData = await fetchRtdbWithFailover('/videos.json?shallow=true', 12000);
      if (!shallowData) {
        return false;
      }

      const remoteKeySet = new Set<string>();
      for (const k of Object.keys(shallowData)) {
        if (!/^\d+$/.test(k)) remoteKeySet.add(k);
      }

      const currentIdSet = new Set(sharedVideos.map((v) => v.id));
      const missingIds = Array.from(remoteKeySet).filter(
        (id) => !currentIdSet.has(id) && !knownInvalidIds.has(id)
      );

      if (missingIds.length === 0) {
        fullCatalogLoaded = true;
        return false;
      }

      if (missingIds.length <= 120) {
        const BATCH_SIZE = 15;
        const fetchedMissing: Video[] = [];
        for (let i = 0; i < missingIds.length; i += BATCH_SIZE) {
          const chunk = missingIds.slice(i, i + BATCH_SIZE);
          const results = await Promise.allSettled(
            chunk.map(async (vidId) => {
              const raw = await fetchVideoByIdAcrossFirebases(vidId);
              const mapped = raw ? mapVideo(vidId, raw) : null;
              return { vidId, mapped };
            })
          );
          for (const res of results) {
            if (res.status === 'fulfilled') {
              if (res.value.mapped && isValidVideo(res.value.mapped)) {
                fetchedMissing.push(res.value.mapped);
              } else {
                knownInvalidIds.add(res.value.vidId);
              }
            }
          }
        }
        if (fetchedMissing.length > 0 && applyMergedVideos(fetchedMissing)) {
          updated = true;
        }
        fullCatalogLoaded = true;
      } else {
        // Walk backwards in 150-key chunks of MISSING keys only, with full failover across all 3 RTDBs
        const sortedMissingKeys = [...missingIds].sort();
        const CHUNK_SIZE = 150;
        const ranges: Array<{ startKey: string; endKey: string }> = [];
        for (let end = sortedMissingKeys.length; end > 0; end -= CHUNK_SIZE) {
          const start = Math.max(0, end - CHUNK_SIZE);
          ranges.push({
            startKey: sortedMissingKeys[start],
            endKey: sortedMissingKeys[end - 1]
          });
        }

        let allChunksSucceeded = true;
        const PARALLEL_CHUNKS = 2;
        for (let i = 0; i < ranges.length; i += PARALLEL_CHUNKS) {
          if (serverLiteLoaded) break;
          const pair = ranges.slice(i, i + PARALLEL_CHUNKS);
          const results = await Promise.all(
            pair.map(async ({ startKey, endKey }) => {
              const rangeQuery = `/videos.json?orderBy=%22$key%22&startAt=${encodeURIComponent(
                JSON.stringify(startKey)
              )}&endAt=${encodeURIComponent(JSON.stringify(endKey))}`;
              return fetchRtdbWithFailover(rangeQuery, 35000);
            })
          );
          for (const chunkRes of results) {
            if (chunkRes && typeof chunkRes === 'object') {
              const list = parseVideoMap(chunkRes);
              if (list.length > 0 && applyMergedVideos(list)) {
                updated = true;
              }
            } else {
              allChunksSucceeded = false;
            }
          }
        }

        if (allChunksSucceeded || serverLiteLoaded) {
          fullCatalogLoaded = true;
        }
      }
    } catch {} finally {
      activeFullSync = null;
    }
    return updated;
  })();

  return activeFullSync;
}

function initSharedVideosListener() {
  if (isVideosInitialized || typeof window === 'undefined') return;
  isVideosInitialized = true;

  purgeLegacyVideoStorage();

  const handleLocalSync = () => {
    const current = getLocalVideos();
    if (!areVideosEqual(sharedVideos, current)) {
      sharedVideos = current;
      notifyVideoSubscribers();
    }
  };

  window.addEventListener(VIDEOS_EVENT, handleLocalSync);

  // Fast Phase 1: immediately load newest 25 keys (reusing HTML preload on boot!) for instant fresh top feed,
  // then top up to newest 120 keys in background if full lite API isn't loaded yet.
  const loadLightVideosFromFirebase = async (isBoot = false): Promise<boolean> => {
    if (activeLightSync) return activeLightSync;

    activeLightSync = (async () => {
      let updated = false;
      let gotAnyFresh = false;
      try {
        // Race primary preloaded endpoint first for zero-wait newest videos on first paint
        const fastPath = '/videos.json?orderBy=%22$key%22&limitToLast=25';
        const fastTop = await Promise.any(
          [RTDB_ENDPOINTS[0], RTDB_ENDPOINTS[1]].map(async (ep) => {
            if (isBoot && ep === RTDB_ENDPOINTS[0]) {
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 9000);
              try {
                const res = await fetch(`${ep}${fastPath}`, {
                  cache: 'default',
                  mode: 'cors',
                  credentials: 'omit',
                  signal: controller.signal
                });
                if (!res.ok) throw new Error('bad status');
                const val = (await res.json()) as Record<string, unknown>;
                if (!val || typeof val !== 'object') throw new Error('empty');
                return val;
              } finally {
                clearTimeout(timer);
              }
            }
            const val = await fetchRtdbJson<Record<string, unknown>>(ep, fastPath, 9000);
            if (!val || typeof val !== 'object') throw new Error('empty');
            return val;
          })
        ).catch(() => null);

        if (fastTop) {
          const topBatch = parseVideoMap(fastTop);
          if (topBatch.length > 0) {
            gotAnyFresh = true;
            if (applyMergedVideos(topBatch)) {
              updated = true;
            }
          }
        }

        // Only expand to 120 keys if Express lite API hasn't already supplied the full catalog
        if (!serverLiteLoaded) {
          const val = await fetchRtdbWithFailover('/videos.json?orderBy=%22$key%22&limitToLast=120', 12000);
          if (val) {
            const recentBatch = parseVideoMap(val);
            if (recentBatch.length > 0) {
              gotAnyFresh = true;
              if (applyMergedVideos(recentBatch)) {
                updated = true;
              }
            }
          }
        }
      } catch {} finally {
        activeLightSync = null;
      }

      // Only fall back to bundled static videos if ALL online sources returned nothing at all
      if (!gotAnyFresh && sharedVideos.length === 0 && !serverLiteLoaded) {
        applyMergedVideos(INITIAL_VIDEOS);
      }
      return updated;
    })();

    return activeLightSync;
  };

  // Lightweight real-time listener on newest 25 keys for instant admin->user updates
  try {
    const recentRef = rtdbQuery(rtdbRef(primaryRealtimeDb, 'videos'), orderByKey(), limitToLast(25));
    rtdbOnValue(recentRef, (snap) => {
      const val = snap.val();
      if (val && typeof val === 'object') {
        const list = parseVideoMap(val);
        if (list.length > 0) {
          applyMergedVideos(list);
        }
      }
    });
  } catch {}

  // Ultra-compact lite catalog endpoint (~123 KB gzipped for ALL videos without base64 bloat)
  // If unavailable (Cloudflare Workers / static deployment), seamlessly load full catalog from Firebase in background.
  const fetchServerApiVideos = () => {
    const req = fetch('/api/videos?mode=lite', { cache: 'no-cache' })
      .then((res) => {
        if (!res.ok) return null;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return null;
        return res.json();
      })
      .then((data) => {
        serverApiChecked = true;
        if (data && data.success && Array.isArray(data.videos) && data.videos.length > 0) {
          serverLiteLoaded = true;
          fullCatalogLoaded = true;
          const serverVideos: Video[] = data.videos
            .map((v: any) => mapVideo(v.id, v))
            .filter((v: Video | null): v is Video => v !== null && isValidVideo(v));
          applyMergedVideos(serverVideos);
        } else {
          // Static / Cloudflare host: no Express API -> ensure full catalog loads progressively from Firebase
          void ensureFullCatalogLoaded();
        }
      })
      .catch(() => {
        serverApiChecked = true;
        void ensureFullCatalogLoaded();
      });
    if (!serverApiCheckPromise) {
      serverApiCheckPromise = req;
    }
  };

  // 1. Run fast Firebase initial load (reusing HTML preload) + Server Lite API check in parallel
  loadLightVideosFromFirebase(true);
  fetchServerApiVideos();

  // 2. Gentle background refresh every 45s & on tab focus
  const poll = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      loadLightVideosFromFirebase();
      fetchServerApiVideos();
      if (serverApiChecked && !serverLiteLoaded && !fullCatalogLoaded) {
        void ensureFullCatalogLoaded();
      }
    }
  };

  setInterval(poll, 45000);
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      poll();
    }
  });
}

// Start fetching the newest videos immediately at module load (before React mounts!)
if (typeof window !== 'undefined') {
  initSharedVideosListener();
}

export function useVideos() {
  const [videos, setVideos] = useState<Video[]>(sharedVideos);
  const [loading, setLoading] = useState(() => sharedVideos.length === 0);

  useEffect(() => {
    initSharedVideosListener();

    if (sharedVideos.length > 0) {
      setLoading(false);
    }

    const listener = (newVideos: Video[]) => {
      setVideos(newVideos);
      if (newVideos.length > 0) {
        setLoading(false);
      }
    };

    videoSubscribers.add(listener);
    return () => {
      videoSubscribers.delete(listener);
    };
  }, []);

  return { videos, loading, error: null };
}

export async function saveVideo(
  id: string | null,
  payload: Partial<Video>
): Promise<string> {
  const now = Date.now();
  const targetId = id || `vid_${now}_${Math.random().toString(36).substring(2, 7)}`;

  const local = sharedVideos.length > 0 ? sharedVideos : getLocalVideos();
  const existing = local.find((v) => v.id === targetId);
  const createdAt = payload.createdAt || existing?.createdAt || now;
  const initialLikes = payload.likes ?? (existing?.likes || 0);
  const initialViews = payload.views ?? (existing?.views || 0);

  let resolvedThumb =
    payload.thumbnailUrl !== undefined ? payload.thumbnailUrl : (existing?.thumbnailUrl || '');
  if (resolvedThumb.startsWith('/api/videos/') && resolvedThumb.endsWith('/thumb')) {
    try {
      const orig = await fetchVideoByIdAcrossFirebases(targetId);
      if (orig && typeof orig.thumbnailUrl === 'string' && orig.thumbnailUrl.trim()) {
        resolvedThumb = orig.thumbnailUrl.trim();
      }
    } catch {}
  }

  const videoData: Video = {
    id: targetId,
    thumbnailUrl: resolvedThumb,
    embedUrl: (payload.embedUrl !== undefined ? payload.embedUrl : (existing?.embedUrl || '')).trim(),
    websiteUrl: (payload.websiteUrl !== undefined ? payload.websiteUrl : (existing?.websiteUrl || '')).trim(),
    title: payload.title !== undefined ? payload.title : (existing?.title || 'Untitled video'),
    sourceName: payload.sourceName !== undefined ? payload.sourceName : (existing?.sourceName || 'Marketify'),
    duration: payload.duration !== undefined ? payload.duration : (existing?.duration || ''),
    status: ((payload.status !== undefined ? payload.status : existing?.status) || 'active') as VideoStatus,
    views: initialViews,
    likes: initialLikes,
    commentsCount: payload.commentsCount ?? (existing?.commentsCount || 0),
    createdAt,
    updatedAt: now
  };

  // 1. Instant local update + event notification (0ms)
  const existingIdx = local.findIndex((v) => v.id === targetId);
  let updatedList = [...local];
  if (existingIdx >= 0) {
    updatedList[existingIdx] = { ...local[existingIdx], ...videoData };
  } else {
    updatedList = [videoData, ...updatedList];
  }
  updatedList.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  sharedVideos = updatedList;
  saveLocalVideos(updatedList);
  notifyVideoSubscribers();
  emitVideosUpdated();

  // 2. Fast Multi-Write sync to ALL 3 Firebase RTDBs (resolves on fastest ~200ms write, replicates rest in background)
  try {
    await dualRtdbSetFast(`videos/${targetId}`, videoData);
  } catch {}

  const adminToken = typeof window !== 'undefined' ? localStorage.getItem('mk-session-token') : null;
  fetch('/api/videos', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {})
    },
    body: JSON.stringify(videoData)
  }).catch(() => {});

  try {
    dualFirestoreSetDoc('videos', targetId, videoData).catch(() => {});
  } catch {}

  return targetId;
}

/**
 * Moves video to 30-Day Recycle Bin (Soft Delete).
 * If the video is > 30 days old, deletion is strictly prohibited (Permanently Locked).
 * Physical data in Firebase is NEVER wiped out.
 */
export async function trashVideo(id: string): Promise<void> {
  const local = sharedVideos.length > 0 ? sharedVideos : getLocalVideos();
  const existing = local.find((v) => v.id === id);
  if (!existing) return;

  if (isPermanentlyLocked(existing)) {
    throw new Error('এই ভিডিওটি ৩০ দিনের বেশি পুরনো হওয়ায় এটি স্থায়ীভাবে লক হয়ে গেছে। এটি ডিলিট করা নিষিদ্ধ।');
  }

  let resolvedThumb = existing.thumbnailUrl || '';
  if (resolvedThumb.startsWith('/api/videos/') && resolvedThumb.endsWith('/thumb')) {
    try {
      const orig = await fetchVideoByIdAcrossFirebases(id);
      if (orig && typeof orig.thumbnailUrl === 'string' && orig.thumbnailUrl.trim()) {
        resolvedThumb = orig.thumbnailUrl.trim();
      }
    } catch {}
  }

  const now = Date.now();
  const trashedVideo: Video = {
    ...existing,
    thumbnailUrl: resolvedThumb,
    status: 'trashed',
    deletedAt: now,
    updatedAt: now
  };

  const updated = local.map((v) => (v.id === id ? trashedVideo : v));
  sharedVideos = updated;
  saveLocalVideos(updated);
  notifyVideoSubscribers();
  emitVideosUpdated();

  // Multi-write trashed state to all Firebase RTDBs & Firestore without replacing base64 thumbnail
  try {
    dualRtdbSet(`videos/${id}`, trashedVideo).catch(() => {});
  } catch {}

  try {
    dualFirestoreSetDoc('videos', id, trashedVideo).catch(() => {});
  } catch {}

  const adminToken = typeof window !== 'undefined' ? localStorage.getItem('mk-session-token') : null;
  fetch(`/api/videos/${encodeURIComponent(id)}/trash`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {})
    },
    body: JSON.stringify({ deletedAt: now })
  }).catch(() => {});
}

export const deleteVideo = trashVideo;

/**
 * Restores a video from Recycle Bin back to active status
 */
export async function restoreVideo(id: string): Promise<void> {
  const local = sharedVideos.length > 0 ? sharedVideos : getLocalVideos();
  const existing = local.find((v) => v.id === id);
  if (!existing) return;

  let resolvedThumb = existing.thumbnailUrl || '';
  if (resolvedThumb.startsWith('/api/videos/') && resolvedThumb.endsWith('/thumb')) {
    try {
      const orig = await fetchVideoByIdAcrossFirebases(id);
      if (orig && typeof orig.thumbnailUrl === 'string' && orig.thumbnailUrl.trim()) {
        resolvedThumb = orig.thumbnailUrl.trim();
      }
    } catch {}
  }

  const now = Date.now();
  const { deletedAt: _removed, ...restExisting } = existing;
  const restoredVideo: Video = {
    ...restExisting,
    thumbnailUrl: resolvedThumb,
    status: 'active',
    updatedAt: now
  };

  const updated = local.map((v) => (v.id === id ? restoredVideo : v));
  sharedVideos = updated;
  saveLocalVideos(updated);
  notifyVideoSubscribers();
  emitVideosUpdated();

  // Multi-write restored active state to all Firebase RTDBs & Firestore
  try {
    dualRtdbSet(`videos/${id}`, restoredVideo).catch(() => {});
  } catch {}

  try {
    dualFirestoreSetDoc('videos', id, restoredVideo).catch(() => {});
  } catch {}

  const adminToken = typeof window !== 'undefined' ? localStorage.getItem('mk-session-token') : null;
  fetch(`/api/videos/${encodeURIComponent(id)}/restore`, {
    method: 'POST',
    headers: {
      ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {})
    }
  }).catch(() => {});
}

export async function bumpVideoCounter(
  id: string,
  field: 'views' | 'likes' | 'commentsCount',
  by = 1
): Promise<number> {
  const local = sharedVideos.length > 0 ? [...sharedVideos] : [...getLocalVideos()];
  const idx = local.findIndex((v) => v.id === id);

  if (idx < 0 || !isValidVideo(local[idx])) return 0;

  const currentVal = local[idx][field] || 0;
  const nextVal = Math.max(0, currentVal + by);
  local[idx] = { ...local[idx], [field]: nextVal, updatedAt: Date.now() };
  sharedVideos = local;
  saveLocalVideos(local);

  // Debounced notification to avoid rerendering during active user interactions
  queueMicrotask(() => {
    notifyVideoSubscribers();
    emitVideosUpdated();
  });

  // Dual update counter in all Firebase RTDBs (only for verified valid videos)
  try {
    dualRtdbSet(`videos/${id}/${field}`, nextVal).catch(() => {});
  } catch {}

  try {
    fetch(`/api/videos/${encodeURIComponent(id)}/bump`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ field, by })
    }).catch(() => {});
  } catch {}

  // Dual increment in both Firestore databases
  try {
    dualFirestoreSetDoc('videos', id, { [field]: increment(by), updatedAt: Date.now() }, { merge: true }).catch(() => {});
  } catch {}

  return nextVal;
}
