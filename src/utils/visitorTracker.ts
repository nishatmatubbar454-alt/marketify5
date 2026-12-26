import { useEffect, useState } from 'react';
import {
  ref as rtdbRef,
  set as rtdbSet,
  remove as rtdbRemove,
  update as rtdbUpdate,
  onDisconnect,
  onValue as rtdbOnValue,
  increment
} from 'firebase/database';
import {
  primaryRealtimeDb,
  secondaryRealtimeDb,
  RTDB_ENDPOINTS,
  fetchRtdbJson
} from '../lib/firebase';
import { detectDevicePlatform, isStandaloneApp } from './analytics';

const SESSION_ID_KEY = 'mk_tab_sid';
const LAST_DAY_KEY = 'mk_vt_last_day';
const LAST_HOUR_KEY = 'mk_vt_last_hour';
const ONLINE_TTL_MS = 90_000; // 90s timeout for dropped mobile connections
const HEARTBEAT_MS = 30_000;

function getSessionId(): string {
  try {
    let sid = sessionStorage.getItem(SESSION_ID_KEY);
    if (!sid) {
      sid = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      sessionStorage.setItem(SESSION_ID_KEY, sid);
    }
    return sid;
  } catch {
    return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function getDhakaDateParts(date = new Date()): { dateKey: string; hourKey: string } {
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);

  const year = dateParts.find((p) => p.type === 'year')?.value || '2026';
  const month = dateParts.find((p) => p.type === 'month')?.value || '01';
  const day = dateParts.find((p) => p.type === 'day')?.value || '01';

  let hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    hour12: false
  }).format(date);
  if (hour === '24') hour = '00';
  hour = hour.padStart(2, '0');

  return { dateKey: `${year}-${month}-${day}`, hourKey: hour };
}

export function getLast7DhakaDateKeys(): string[] {
  const keys: string[] = [];
  const now = Date.now();
  for (let i = 6; i >= 0; i--) {
    keys.push(getDhakaDateParts(new Date(now - i * 86_400_000)).dateKey);
  }
  return keys;
}

function isAdminPath(pathname: string): boolean {
  return pathname.startsWith('/erfan') || pathname.startsWith('/admin');
}

function normalizePathLabel(pathname: string): string {
  if (pathname === '/' || !pathname) return 'Home';
  if (pathname.startsWith('/video/')) return 'Video Player';
  if (pathname.startsWith('/trending')) return 'Trending';
  if (pathname.startsWith('/history')) return 'History';
  if (pathname.startsWith('/favorites')) return 'Favorites';
  return 'Other';
}

function writeDailyIncrements(pathname: string) {
  if (typeof window === 'undefined' || isAdminPath(pathname)) return;
  const { dateKey, hourKey } = getDhakaDateParts();
  const fullHourToken = `${dateKey}_${hourKey}`;
  const platform = detectDevicePlatform();

  let isNewToday = false;
  let isNewThisHour = false;
  try {
    if (localStorage.getItem(LAST_DAY_KEY) !== dateKey) {
      isNewToday = true;
      localStorage.setItem(LAST_DAY_KEY, dateKey);
    }
    if (localStorage.getItem(LAST_HOUR_KEY) !== fullHourToken) {
      isNewThisHour = true;
      localStorage.setItem(LAST_HOUR_KEY, fullHourToken);
    }
  } catch {
    isNewToday = true;
    isNewThisHour = true;
  }

  const updates: Record<string, unknown> = {
    pageViews: increment(1),
    updatedAt: Date.now()
  };

  if (isNewToday) {
    updates.visitors = increment(1);
    updates[`devices/${platform}`] = increment(1);
  }
  if (isNewThisHour) {
    updates[`hourly/${hourKey}`] = increment(1);
  }

  [primaryRealtimeDb, secondaryRealtimeDb].forEach((db) => {
    try {
      void rtdbUpdate(rtdbRef(db, `analytics/trafficDaily/${dateKey}`), updates).catch(() => {});
    } catch {}
  });
}

export function useVisitorTracking(pathname: string) {
  // Record visit & pageview whenever public route changes
  useEffect(() => {
    if (isAdminPath(pathname)) return;
    writeDailyIncrements(pathname);
  }, [pathname]);

  // Maintain live online presence on public routes (never tracks admin routes)
  useEffect(() => {
    if (typeof window === 'undefined' || isAdminPath(pathname)) return;

    const sessionId = getSessionId();
    const platform = detectDevicePlatform();
    const isStandalone = isStandaloneApp();

    const pushPresence = () => {
      const payload = {
        lastSeen: Date.now(),
        path: normalizePathLabel(pathname),
        device: platform,
        isStandalone
      };
      [primaryRealtimeDb, secondaryRealtimeDb].forEach((db) => {
        try {
          const ref = rtdbRef(db, `analytics/onlineUsers/${sessionId}`);
          void onDisconnect(ref).remove().catch(() => {});
          void rtdbSet(ref, payload).catch(() => {});
        } catch {}
      });
    };

    const removePresence = () => {
      [primaryRealtimeDb, secondaryRealtimeDb].forEach((db) => {
        try {
          void rtdbRemove(rtdbRef(db, `analytics/onlineUsers/${sessionId}`)).catch(() => {});
        } catch {}
      });
    };

    pushPresence();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        pushPresence();
      }
    }, HEARTBEAT_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        pushPresence();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', removePresence);
    window.addEventListener('beforeunload', removePresence);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', removePresence);
      window.removeEventListener('beforeunload', removePresence);
    };
  }, [pathname]);
}

export interface OnlineUserEntry {
  sessionId: string;
  lastSeen: number;
  path: string;
  device: 'Android' | 'iOS' | 'Desktop';
  isStandalone?: boolean;
}

export interface DailyTrafficRecord {
  dateKey: string;
  visitors: number;
  pageViews: number;
  hourly: number[]; // length 24 (index 0..23)
  devices: {
    Android: number;
    iOS: number;
    Desktop: number;
  };
}

function parseDailyRecord(dateKey: string, raw: unknown): DailyTrafficRecord {
  const hourly = Array.from({ length: 24 }, () => 0);
  const devices = { Android: 0, iOS: 0, Desktop: 0 };
  let visitors = 0;
  let pageViews = 0;

  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    visitors = Math.max(0, Number(obj.visitors) || 0);
    pageViews = Math.max(0, Number(obj.pageViews) || 0);

    if (obj.hourly && typeof obj.hourly === 'object') {
      const hObj = obj.hourly as Record<string, unknown>;
      for (let h = 0; h < 24; h++) {
        const key = String(h).padStart(2, '0');
        const val = Number(hObj[key] ?? hObj[String(h)]) || 0;
        hourly[h] = Math.max(0, val);
      }
    }

    if (obj.devices && typeof obj.devices === 'object') {
      const dObj = obj.devices as Record<string, unknown>;
      devices.Android = Math.max(0, Number(dObj.Android) || 0);
      devices.iOS = Math.max(0, Number(dObj.iOS) || 0);
      devices.Desktop = Math.max(0, Number(dObj.Desktop) || 0);
    }
  }

  return { dateKey, visitors, pageViews, hourly, devices };
}

export function useLiveVisitorStats(selectedDateKey: string) {
  const [onlineUsers, setOnlineUsers] = useState<OnlineUserEntry[]>([]);
  const [dailyMap, setDailyMap] = useState<Record<string, DailyTrafficRecord>>({});
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());

  // Re-evaluate TTL every 15s so stale sessions disappear smoothly
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  // Subscribe to real-time online users
  useEffect(() => {
    const parseOnline = (val: unknown) => {
      if (!val || typeof val !== 'object') {
        setOnlineUsers([]);
        return;
      }
      const list: OnlineUserEntry[] = [];
      for (const [sessionId, entry] of Object.entries(val as Record<string, unknown>)) {
        if (!entry || typeof entry !== 'object') continue;
        const e = entry as Record<string, unknown>;
        const lastSeen = Number(e.lastSeen) || 0;
        if (lastSeen <= 0) continue;
        const rawDev = String(e.device || 'Desktop');
        const device: 'Android' | 'iOS' | 'Desktop' =
          rawDev === 'Android' || rawDev === 'iOS' ? rawDev : 'Desktop';
        list.push({
          sessionId,
          lastSeen,
          path: typeof e.path === 'string' && e.path ? e.path : 'Home',
          device,
          isStandalone: Boolean(e.isStandalone)
        });
      }
      setOnlineUsers(list);
    };

    let unsubSecondary = () => {};
    const unsubPrimary = rtdbOnValue(
      rtdbRef(primaryRealtimeDb, 'analytics/onlineUsers'),
      (snap) => parseOnline(snap.val()),
      () => {
        unsubSecondary = rtdbOnValue(
          rtdbRef(secondaryRealtimeDb, 'analytics/onlineUsers'),
          (snap) => parseOnline(snap.val())
        );
      }
    );

    return () => {
      unsubPrimary();
      unsubSecondary();
    };
  }, []);

  // Fetch last 7 days + live listen on selected day
  useEffect(() => {
    let active = true;
    const keys = getLast7DhakaDateKeys();
    const targetKeys = keys.includes(selectedDateKey) ? keys : [...keys, selectedDateKey];

    Promise.all(
      targetKeys.map(async (dk) => {
        const res = await Promise.any(
          RTDB_ENDPOINTS.slice(0, 2).map(async (ep) => {
            const val = await fetchRtdbJson<Record<string, unknown>>(
              ep,
              `/analytics/trafficDaily/${dk}.json`,
              8000
            );
            return val;
          })
        ).catch(() => null);
        return parseDailyRecord(dk, res);
      })
    ).then((records) => {
      if (!active) return;
      setDailyMap((prev) => {
        const next = { ...prev };
        for (const r of records) next[r.dateKey] = r;
        return next;
      });
      setLoading(false);
    });

    let unsubSecondary = () => {};
    const unsubPrimary = rtdbOnValue(
      rtdbRef(primaryRealtimeDb, `analytics/trafficDaily/${selectedDateKey}`),
      (snap) => {
        if (!active) return;
        const parsed = parseDailyRecord(selectedDateKey, snap.val());
        setDailyMap((prev) => ({ ...prev, [selectedDateKey]: parsed }));
        setLoading(false);
      },
      () => {
        unsubSecondary = rtdbOnValue(
          rtdbRef(secondaryRealtimeDb, `analytics/trafficDaily/${selectedDateKey}`),
          (snap) => {
            if (!active) return;
            const parsed = parseDailyRecord(selectedDateKey, snap.val());
            setDailyMap((prev) => ({ ...prev, [selectedDateKey]: parsed }));
            setLoading(false);
          }
        );
      }
    );

    return () => {
      active = false;
      unsubPrimary();
      unsubSecondary();
    };
  }, [selectedDateKey]);

  const activeOnlineUsers = onlineUsers.filter((u) => now - u.lastSeen <= ONLINE_TTL_MS);
  const last7Keys = getLast7DhakaDateKeys();
  const last7Days = last7Keys.map(
    (dk) => dailyMap[dk] || parseDailyRecord(dk, null)
  );
  const selectedDay = dailyMap[selectedDateKey] || parseDailyRecord(selectedDateKey, null);
  const total7DayVisitors = last7Days.reduce((sum, d) => sum + d.visitors, 0);

  return {
    loading,
    activeOnlineUsers,
    selectedDay,
    last7Days,
    total7DayVisitors,
    refresh: () => setNow(Date.now())
  };
}
