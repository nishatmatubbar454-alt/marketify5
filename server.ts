import 'dotenv/config';
import express from 'express';
import compression from 'compression';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';

const portArgIdx = process.argv.indexOf('--port');
const PORT = portArgIdx !== -1 && process.argv[portArgIdx + 1] ? Number(process.argv[portArgIdx + 1]) : 3000;
const DATA_DIR = path.join(process.cwd(), 'data');
const VIDEOS_FILE = path.join(DATA_DIR, 'videos.json');
const ADS_FILE = path.join(DATA_DIR, 'ads.json');
const AUTH_FILE = path.join(DATA_DIR, 'admin-auth.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'admin-sessions.json');
const ANALYTICS_FILE = path.join(DATA_DIR, 'analytics.json');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DEFAULT_BANNER_SCRIPT = `<script>
  atOptions = {
    'key' : '280410b8223e51dae425f09c7a2f0eb1',
    'format' : 'iframe',
    'height' : 60,
    'width' : 468,
    'params' : {}
  };
</script>
<script src="https://glamourpicklessteward.com/280410b8223e51dae425f09c7a2f0eb1/invoke.js"></script>`;

const DEFAULT_SOCIAL_BAR_1 = `<script src="https://glamourpicklessteward.com/a4/12/67/a412679a12b000c8cd0a802095a46290.js"></script>`;
const DEFAULT_SOCIAL_BAR_2 = `<script src="https://glamourpicklessteward.com/a4/12/67/a412679a12b000c8fd0a802095a46290.js"></script>`;

const INITIAL_ADS = [
  {
    id: 'banner_468x60',
    name: '468x60 Banner Ad',
    type: 'banner_468x60',
    script: DEFAULT_BANNER_SCRIPT,
    status: 'on',
    placement: 'Public Feed & Video Page',
    createdAt: Date.now(),
    updatedAt: Date.now()
  },
  {
    id: 'social_bar_1',
    name: 'Social Bar Ad #1',
    type: 'social_bar',
    script: DEFAULT_SOCIAL_BAR_1,
    status: 'on',
    placement: 'Public Frontend',
    createdAt: Date.now(),
    updatedAt: Date.now()
  },
  {
    id: 'social_bar_2',
    name: 'Social Bar Ad #2',
    type: 'social_bar',
    script: DEFAULT_SOCIAL_BAR_2,
    status: 'on',
    placement: 'Public Frontend',
    createdAt: Date.now(),
    updatedAt: Date.now()
  }
];

const INITIAL_VIDEOS: Array<{
  id: string;
  thumbnailUrl: string;
  embedUrl: string;
  title: string;
  sourceName: string;
  duration: string;
  status: string;
  views: number;
  likes: number;
  commentsCount: number;
  createdAt: number;
  updatedAt: number;
}> = [];

let inMemoryServerVideos: any[] | null = null;
let inMemoryServerAds: any[] | null = null;

function isValidServerVideo(v: any) {
  if (!v || !v.id) return false;
  const hasEmbed = typeof v.embedUrl === 'string' && v.embedUrl.trim().length > 0;
  const hasWebsite =
    (typeof v.websiteUrl === 'string' && v.websiteUrl.trim().length > 0) ||
    (typeof v.targetUrl === 'string' && v.targetUrl.trim().length > 0);
  return hasEmbed || hasWebsite;
}

function readVideos() {
  if (inMemoryServerVideos !== null) {
    return inMemoryServerVideos;
  }
  try {
    if (fs.existsSync(VIDEOS_FILE)) {
      const data = fs.readFileSync(VIDEOS_FILE, 'utf-8');
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) {
        inMemoryServerVideos = parsed.filter(isValidServerVideo);
        return inMemoryServerVideos;
      }
    }
  } catch (err) {
    console.error('Error reading videos:', err);
  }
  inMemoryServerVideos = INITIAL_VIDEOS;
  return inMemoryServerVideos;
}

function writeVideos(videos: any[]) {
  const valid = videos.filter(isValidServerVideo);
  inMemoryServerVideos = valid;
  try {
    fs.writeFileSync(VIDEOS_FILE, JSON.stringify(valid, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing videos:', err);
  }
}

function readAds() {
  if (inMemoryServerAds !== null) {
    return inMemoryServerAds;
  }
  try {
    if (fs.existsSync(ADS_FILE)) {
      const data = fs.readFileSync(ADS_FILE, 'utf-8');
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) {
        inMemoryServerAds = parsed;
        return inMemoryServerAds;
      }
    }
  } catch (err) {
    console.error('Error reading ads:', err);
  }
  inMemoryServerAds = INITIAL_ADS;
  return inMemoryServerAds;
}

function writeAds(ads: any[]) {
  inMemoryServerAds = ads;
  try {
    fs.writeFileSync(ADS_FILE, JSON.stringify(ads, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing ads:', err);
  }
}

const RTDB_ENDPOINTS = [
  'https://maka-bfd59-default-rtdb.firebaseio.com',
  'https://himrw-fae65-default-rtdb.firebaseio.com',
  'https://backup-markitify-default-rtdb.firebaseio.com'
];

let serverReadCounter = 0;
function getBalancedEndpoints(subpath: string = '') {
  const p = subpath.startsWith('/') ? subpath : `/${subpath}`;
  const pickFirst = (serverReadCounter++) % 2 === 0;
  return [
    `${RTDB_ENDPOINTS[pickFirst ? 0 : 1]}${p}`,
    `${RTDB_ENDPOINTS[pickFirst ? 1 : 0]}${p}`
  ];
}

let lastFirebaseSyncError = 0;
const FIREBASE_RETRY_COOLDOWN = 15000;
let lastFullFirebaseSyncAt = 0;

function mergeServerVideoList(localVideos: any[], incomingEntries: Array<[string, any]>): { validList: any[]; validIds: Set<string>; changed: boolean } {
  const mergedMap = new Map<string, any>();
  for (const v of localVideos) {
    if (v && v.id && (v.embedUrl || v.websiteUrl)) {
      mergedMap.set(v.id, v);
    }
  }

  const validIds = new Set<string>();
  let changed = false;

  for (const [id, val] of incomingEntries) {
    if (!val || typeof val !== 'object' || /^\d+$/.test(id)) continue;
    const v = val as any;
    const hasEmbed = v.embedUrl && typeof v.embedUrl === 'string' && v.embedUrl.trim();
    const hasWebsite = v.websiteUrl && typeof v.websiteUrl === 'string' && v.websiteUrl.trim();
    if (!hasEmbed && !hasWebsite) continue;

    validIds.add(id);
    const candidate = { id, ...v };
    const existing = mergedMap.get(id);
    if (!existing) {
      mergedMap.set(id, candidate);
      changed = true;
    } else {
      const prevTime = existing.updatedAt || existing.createdAt || 0;
      const nextTime = candidate.updatedAt || candidate.createdAt || 0;
      if (
        nextTime > prevTime ||
        candidate.status !== existing.status ||
        (candidate.views || 0) > (existing.views || 0) ||
        (candidate.likes || 0) > (existing.likes || 0)
      ) {
        mergedMap.set(id, {
          ...existing,
          ...candidate,
          thumbnailUrl: candidate.thumbnailUrl || existing.thumbnailUrl || '',
          embedUrl: candidate.embedUrl || existing.embedUrl || '',
          websiteUrl: candidate.websiteUrl || existing.websiteUrl || '',
          views: Math.max(existing.views || 0, candidate.views || 0),
          likes: Math.max(existing.likes || 0, candidate.likes || 0)
        });
        changed = true;
      }
    }
  }

  const validList = Array.from(mergedMap.values()).sort(
    (a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0)
  );
  return { validList, validIds, changed };
}

async function syncRecentFromFirebase() {
  const localVideos = readVideos();
  const [url1, url2] = getBalancedEndpoints('/videos.json?orderBy=%22$key%22&limitToLast=120');
  const url3 = `${RTDB_ENDPOINTS[2]}/videos.json?orderBy=%22$key%22&limitToLast=120`;

  for (const url of [url1, url2, url3]) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timeoutId));
      if (!res.ok) continue;
      const data = await res.json();
      if (!data || typeof data !== 'object') continue;

      const { validList, changed } = mergeServerVideoList(localVideos, Object.entries(data));
      if (changed) {
        writeVideos(validList);
      }
      return validList;
    } catch {}
  }
  return localVideos;
}

async function syncFromFirebase(forceFull = false) {
  if (!forceFull && Date.now() - lastFirebaseSyncError < FIREBASE_RETRY_COOLDOWN) {
    return readVideos();
  }

  const localVideos = readVideos();
  const needFull = forceFull || localVideos.length < 100 || Date.now() - lastFullFirebaseSyncAt > 5 * 60 * 1000;
  if (!needFull) {
    return syncRecentFromFirebase();
  }

  let currentList = localVideos;
  let anyRemoteSuccess = false;
  const endpointVideoIds = new Map<string, Set<string>>();

  for (const base of RTDB_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);
      const res = await fetch(`${base}/videos.json`, {
        signal: controller.signal
      }).finally(() => clearTimeout(timeoutId));

      if (!res.ok) continue;
      const data = await res.json();
      if (!data || typeof data !== 'object') continue;

      anyRemoteSuccess = true;
      const { validList, validIds } = mergeServerVideoList(currentList, Object.entries(data));
      currentList = validList;
      endpointVideoIds.set(base, validIds);
      if (!forceFull) break;
    } catch {
      // Fail over to next RTDB endpoint
    }
  }

  if (!anyRemoteSuccess) {
    lastFirebaseSyncError = Date.now();
    return localVideos;
  }

  lastFullFirebaseSyncAt = Date.now();
  writeVideos(currentList);

  // Background auto-heal during full sync: replicate any missing videos across RTDBs
  for (const [base, validIds] of endpointVideoIds.entries()) {
    const missing = currentList.filter((v) => !validIds.has(v.id)).slice(0, 50);
    for (const m of missing) {
      fetch(`${base}/videos/${encodeURIComponent(m.id)}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(m)
      }).catch(() => {});
    }
  }

  return currentList;
}

async function syncToFirebase(videoId: string, videoObj: any) {
  if (!videoObj || (!videoObj.embedUrl && !videoObj.websiteUrl)) return;
  const body = JSON.stringify(videoObj);

  // Multi-Write to ALL 3 Firebase RTDB instances (Primary, Secondary, Dedicated Backup) concurrently
  await Promise.allSettled(
    RTDB_ENDPOINTS.map(async (base) => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);
        await fetch(`${base}/videos/${encodeURIComponent(videoId)}.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: controller.signal
        }).finally(() => clearTimeout(timeoutId));
      } catch {}
    })
  );
}

async function deleteFromFirebase(videoId: string) {
  // Dual-Delete from BOTH Firebase RTDB instances concurrently
  await Promise.allSettled(
    RTDB_ENDPOINTS.map(async (base) => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        await fetch(`${base}/videos/${encodeURIComponent(videoId)}.json`, {
          method: 'DELETE',
          signal: controller.signal
        }).finally(() => clearTimeout(timeoutId));
      } catch {}
    })
  );
}

async function syncAdsFromFirebase() {
  if (Date.now() - lastFirebaseSyncError < FIREBASE_RETRY_COOLDOWN) {
    return readAds();
  }

  const dedup = new Map<string, any>();
  let anyRemoteSuccess = false;

  await Promise.allSettled(
    RTDB_ENDPOINTS.map(async (base) => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        const res = await fetch(`${base}/ads.json`, {
          signal: controller.signal
        }).finally(() => clearTimeout(timeoutId));

        if (!res.ok) return;
        const data = await res.json();
        if (!data || typeof data !== 'object') return;

        anyRemoteSuccess = true;
        const entries = Array.isArray(data)
          ? data.map((item, idx) => [String(idx), item] as const)
          : Object.entries(data);

        for (const [key, val] of entries) {
          if (!val || typeof val !== 'object') continue;
          const v = val as any;
          const resolvedId = typeof v.id === 'string' && v.id.trim() ? v.id.trim() : key;
          if (!resolvedId) continue;

          const candidate = { ...v, id: resolvedId };
          const existing = dedup.get(resolvedId);
          if (!existing || (candidate.updatedAt || 0) >= (existing.updatedAt || 0)) {
            dedup.set(resolvedId, candidate);
          }
        }
      } catch {}
    })
  );

  if (anyRemoteSuccess) {
    const list = Array.from(dedup.values()).sort(
      (a: any, b: any) => (a.createdAt || 0) - (b.createdAt || 0)
    );
    if (list.length > 0) {
      writeAds(list);
      return list;
    }
  }

  return readAds();
}

async function syncAdToFirebase(adId: string, adObj: any) {
  const body = JSON.stringify(adObj);
  // Multi-write ads to ALL 3 Firebase RTDB instances
  await Promise.allSettled(
    RTDB_ENDPOINTS.map(async (base) => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);
        await fetch(`${base}/ads/${encodeURIComponent(adId)}.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: controller.signal
        }).finally(() => clearTimeout(timeoutId));
      } catch {}
    })
  );
}

async function deleteAdFromFirebase(adId: string) {
  // Multi-delete ads from ALL 3 Firebase RTDB instances
  await Promise.allSettled(
    RTDB_ENDPOINTS.map(async (base) => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);
        await fetch(`${base}/ads/${encodeURIComponent(adId)}.json`, {
          method: 'DELETE',
          signal: controller.signal
        }).finally(() => clearTimeout(timeoutId));
      } catch {}
    })
  );
}

// Initial instant recent sync + full merge + periodic incremental sync every 25s (full merge every 5m)
syncRecentFromFirebase().catch(() => {});
syncFromFirebase();
syncAdsFromFirebase();
setInterval(() => {
  syncFromFirebase().catch(() => {});
  syncAdsFromFirebase().catch(() => {});
}, 25000);

async function startServer() {
  const app = express();
  app.use(compression({
    level: 9,
    threshold: 128
  }) as any);
  app.use(express.json({ limit: '10mb' }));

  // --- Security Headers Middleware ---
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // --- API Rate Limiter (Protects against DDoS, Brute Force & Scraping) ---
  const ipRequestCounts = new Map<string, { count: number; resetAt: number }>();
  app.use('/api', (req, res, next) => {
    const rawIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const entry = ipRequestCounts.get(rawIp) || { count: 0, resetAt: now + 60000 };
    if (now > entry.resetAt) {
      entry.count = 0;
      entry.resetAt = now + 60000;
    }
    entry.count++;
    ipRequestCounts.set(rawIp, entry);
    if (entry.count > 300) {
      return res.status(429).json({ success: false, error: 'Too many requests. Please slow down.' });
    }
    next();
  });

  // Periodic rate limiter memory cleanup
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of ipRequestCounts.entries()) {
      if (now > v.resetAt) ipRequestCounts.delete(k);
    }
  }, 120000);

  // --- Admin Security & Cryptographic Auth State ---
  const readAuthConfig = () => {
    try {
      if (fs.existsSync(AUTH_FILE)) {
        return JSON.parse(fs.readFileSync(AUTH_FILE, 'utf-8'));
      }
    } catch {}
    const fallback = {
      salt: 'mk_sec_7459ded438aa25c4',
      hash: '8cb9c52c2824bdf301e10be312b2e87b15d331d996b260b6b2fd981beaf1be26',
      iterations: 100000,
      algorithm: 'pbkdf2-sha256',
      updatedAt: Date.now()
    };
    try {
      fs.writeFileSync(AUTH_FILE, JSON.stringify(fallback, null, 2), 'utf-8');
    } catch {}
    return fallback;
  };

  const readSessions = (): Record<string, { role: string; createdAt: number; expiresAt: number }> => {
    try {
      if (fs.existsSync(SESSIONS_FILE)) {
        return JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf-8'));
      }
    } catch {}
    return {};
  };

  const writeSessions = (sessions: Record<string, any>) => {
    try {
      fs.writeFileSync(SESSIONS_FILE, JSON.stringify(sessions, null, 2), 'utf-8');
    } catch {}
  };

  const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();

  // Timing-safe password verification: strictly ONLY 445566N
  const verifyPassHash = (password: string): boolean => {
    const authConfig = readAuthConfig();
    const clean = (password || '').trim();
    if (!clean) return false;

    // Strictly ONLY 445566N (case-insensitive)
    if (clean.toUpperCase() !== '445566N') {
      return false;
    }

    const computedHash = crypto
      .pbkdf2Sync('445566N', authConfig.salt, authConfig.iterations || 100000, 32, 'sha256')
      .toString('hex');
    const storedBuf = Buffer.from(authConfig.hash, 'hex');
    const computedBuf = Buffer.from(computedHash, 'hex');
    if (storedBuf.length === computedBuf.length && crypto.timingSafeEqual(storedBuf, computedBuf)) {
      return true;
    }
    return false;
  };

  const getServerSessionSecret = (): string => {
    const envSec = (process.env.SESSION_SECRET || process.env.R2_CONFIG_ENC_KEY || '').trim();
    if (envSec) return envSec;
    const authConfig = readAuthConfig();
    return `${authConfig.salt}:${authConfig.hash}`;
  };

  const createServerSessionToken = (): string => {
    const exp = Date.now() + 7 * 24 * 60 * 60 * 1000;
    const payload = `mk_w_${exp}`;
    const sig = crypto.createHmac('sha256', getServerSessionSecret()).update(payload).digest('hex');
    return `${payload}.${sig}`;
  };

  const verifyServerSignedToken = (token: string): boolean => {
    if (!token || !token.startsWith('mk_w_')) return false;
    const dotIdx = token.indexOf('.');
    if (dotIdx <= 0) return false;
    const payload = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    const exp = Number(payload.slice(5));
    if (!Number.isFinite(exp) || exp <= Date.now()) return false;
    const expected = crypto.createHmac('sha256', getServerSessionSecret()).update(payload).digest('hex');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  // Strict Admin Authorization Middleware
  function requireAdminAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim() || (req.headers['x-admin-token'] as string);
    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'প্রবেশাধিকার সংরক্ষিত: এডমিন প্রমাণীকরণ আবশ্যক (Unauthorized access. Valid admin token required).'
      });
    }
    const sessions = readSessions();
    const session = sessions[token];
    if (session && session.role === 'admin' && session.expiresAt > Date.now()) {
      (req as any).adminSession = session;
      return next();
    }
    if (verifyServerSignedToken(token) && !sessions[`revoked:${token}`]) {
      (req as any).adminSession = { role: 'admin', createdAt: Date.now(), expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000 };
      return next();
    }
    return res.status(401).json({
      success: false,
      error: 'সেশন মেয়াদোত্তীর্ণ বা অবৈধ। দয়া করে পুনরায় লগইন করুন।'
    });
  }

  // Safe URL scheme verification (guards against XSS pseudo-protocols)
  function isSafeUrl(url: any): boolean {
    if (typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    if (/^(javascript:|data:|vbscript:)/i.test(trimmed)) return false;
    return /^https?:\/\//i.test(trimmed) || /<iframe/i.test(trimmed) || /^\/\//i.test(trimmed);
  }

  function isSafeThumbnailUrl(url: any): boolean {
    if (isSafeUrl(url)) return true;
    if (typeof url !== 'string') return false;
    const trimmed = url.trim();
    return /^data:image\/(png|jpe?g|webp|gif|avif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed);
  }

  // --- Public Read APIs ---
  app.get('/api/videos', (req, res) => {
    const videos = readVideos();
    const isLite = req.query.mode === 'lite' || req.query.lite === '1';
    let maxUpdated = 0;
    let activeCount = 0;
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      const t = v.updatedAt || v.createdAt || 0;
      if (t > maxUpdated) maxUpdated = t;
      if ((v.status || 'active') === 'active') activeCount++;
    }
    const etag = `W/"vid-${isLite ? 'lite-' : ''}${videos.length}-${activeCount}-${maxUpdated}"`;

    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }

    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');

    if (isLite) {
      const liteVideos = videos.map((v: any) => {
        const thumb = typeof v.thumbnailUrl === 'string' ? v.thumbnailUrl : '';
        if (thumb.startsWith('data:image/') && thumb.length > 512) {
          return {
            ...v,
            thumbnailUrl: `/api/videos/${encodeURIComponent(v.id)}/thumb`
          };
        }
        return v;
      });
      return res.json({ success: true, mode: 'lite', videos: liteVideos });
    }

    res.json({ success: true, videos });
  });

  app.get('/api/videos/:id/thumb', (req, res) => {
    const { id } = req.params;
    const videos = readVideos();
    const found = videos.find((v: any) => v.id === id);
    if (!found || !found.thumbnailUrl) {
      return res.status(404).end();
    }
    const thumb = String(found.thumbnailUrl).trim();
    const dataMatch = thumb.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/i);
    if (dataMatch) {
      const mimeType = dataMatch[1];
      const imgBuffer = Buffer.from(dataMatch[2], 'base64');
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      return res.send(imgBuffer);
    }
    if (/^https?:\/\//i.test(thumb)) {
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.redirect(302, thumb);
    }
    return res.status(404).end();
  });

  app.get('/api/videos/:id', (req, res) => {
    const { id } = req.params;
    const videos = readVideos();
    const found = videos.find((v: any) => v.id === id);
    if (found) {
      return res.json({ success: true, video: found });
    }
    res.status(404).json({ success: false, error: 'Video not found' });
  });

  app.get('/api/ads', (req, res) => {
    const ads = readAds();
    const maxUpdated = ads.reduce((max: number, a: any) => Math.max(max, a?.updatedAt || a?.createdAt || 0), 0);
    const activeSig = ads.map((a: any) => `${a.id}:${a.status}:${a.type}`).join(',');
    const etag = `W/"ads-${ads.length}-${maxUpdated}-${Buffer.from(activeSig).toString('base64').slice(0, 12)}"`;

    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }

    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.json({ success: true, ads });
  });

  app.get('/api/admin/dual-status', (_req, res) => {
    res.json({
      success: true,
      activeProjects: [
        { id: 'maka-bfd59', role: 'Primary & Realtime DB', url: RTDB_ENDPOINTS[0] },
        { id: 'himrw-fae65', role: 'Secondary Load Balancer', url: RTDB_ENDPOINTS[1] },
        { id: 'backup-markitify', role: 'Dedicated Safe Cloud Backup (All Data Stored)', url: RTDB_ENDPOINTS[2] }
      ],
      loadBalancing: 'Multi-Cluster Active Replication & Instant Failover',
      replication: 'Active-Active Multi-Cluster Sync + Dedicated Safe Backup Vault'
    });
  });

  // --- Controlled Public Views / Likes Bump (Rate-Limited & Validated) ---
  const bumpRateMap = new Map<string, { count: number; resetAt: number }>();
  app.post('/api/videos/:id/bump', (req, res) => {
    const rawIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const bEntry = bumpRateMap.get(rawIp) || { count: 0, resetAt: now + 60000 };
    if (now > bEntry.resetAt) {
      bEntry.count = 0;
      bEntry.resetAt = now + 60000;
    }
    bEntry.count++;
    bumpRateMap.set(rawIp, bEntry);
    if (bEntry.count > 60) {
      return res.status(429).json({ success: false, error: 'Rate limit exceeded for views/likes' });
    }

    const { id } = req.params;
    let { field, by = 1 } = req.body || {};
    by = Number(by);
    if (isNaN(by) || by < 1 || by > 5) by = 1;

    const videos = readVideos();
    const idx = videos.findIndex((v: any) => v.id === id);
    if (idx >= 0 && (field === 'views' || field === 'likes' || field === 'commentsCount')) {
      videos[idx][field] = Math.max(0, (videos[idx][field] || 0) + by);
      videos[idx].updatedAt = Date.now();
      writeVideos(videos);
      syncToFirebase(id, videos[idx]);
      return res.json({ success: true, count: videos[idx][field] });
    }
    return res.status(404).json({ success: false, error: 'Video not found' });
  });

  // --- Admin Authentication Endpoints ---
  app.post('/api/auth/login', (req, res) => {
    const rawIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const attempt = loginAttempts.get(rawIp) || { count: 0, lockedUntil: 0 };

    const { password } = req.body || {};
    if (!password || typeof password !== 'string') {
      return res.status(400).json({ success: false, error: 'Password is required' });
    }

    const isValid = verifyPassHash(password);
    if (!isValid) {
      if (attempt.lockedUntil > now) {
        const remainingMinutes = Math.ceil((attempt.lockedUntil - now) / 60000);
        return res.status(429).json({
          success: false,
          error: `অত্যধিক ভুল চেষ্টার কারণে একাউন্ট সাময়িকভাবে লক হয়েছে। অনুগ্রহ করে ${remainingMinutes} মিনিট পর আবার চেষ্টা করুন।`
        });
      }

      attempt.count += 1;
      if (attempt.count >= 5) {
        attempt.lockedUntil = now + 15 * 60 * 1000;
        attempt.count = 0;
      }
      loginAttempts.set(rawIp, attempt);
      return setTimeout(() => {
        res.status(401).json({ success: false, error: 'ভুল পাসওয়ার্ড! অ্যাক্সেস প্রত্যাখ্যাত।' });
      }, 350);
    }

    // Correct password provided - clear lock completely
    loginAttempts.delete(rawIp);

    const token = createServerSessionToken();
    const sessions = readSessions();
    const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
    sessions[token] = {
      role: 'admin',
      createdAt: now,
      expiresAt: now + SEVEN_DAYS
    };
    writeSessions(sessions);

    return res.json({
      success: true,
      token,
      session: {
        role: 'admin',
        name: 'Administrator'
      }
    });
  });

  app.post('/api/auth/verify', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = (authHeader.replace(/^Bearer\s+/i, '').trim()) || (req.body?.token || '').trim();
    if (!token) {
      return res.status(401).json({ success: false, valid: false });
    }
    const sessions = readSessions();
    const session = sessions[token];
    if (session && session.expiresAt > Date.now()) {
      return res.json({ success: true, valid: true, session: { role: session.role, name: 'Administrator' } });
    }
    if (verifyServerSignedToken(token) && !sessions[`revoked:${token}`]) {
      return res.json({ success: true, valid: true, session: { role: 'admin', name: 'Administrator' } });
    }
    return res.status(401).json({ success: false, valid: false });
  });

  app.post('/api/auth/logout', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = (authHeader.replace(/^Bearer\s+/i, '').trim()) || (req.body?.token || '').trim();
    if (token) {
      const sessions = readSessions();
      delete sessions[token];
      if (token.startsWith('mk_w_')) {
        sessions[`revoked:${token}`] = { role: 'revoked', createdAt: Date.now(), expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000 };
      }
      writeSessions(sessions);
    }
    res.json({ success: true });
  });

  app.post('/api/auth/change-password', requireAdminAuth, (req, res) => {
    const authHeader = req.headers.authorization || '';
    const currentToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, error: 'Current and new passwords are required' });
    }

    if (!verifyPassHash(String(currentPassword).trim())) {
      return res.status(400).json({ success: false, error: 'বর্তমান পাসওয়ার্ডটি সঠিক নয়!' });
    }

    if (String(newPassword).trim().length < 4) {
      return res.status(400).json({ success: false, error: 'নতুন পাসওয়ার্ড অন্তত ৪ অক্ষরের হতে হবে।' });
    }

    const newSalt = 'mk_' + crypto.randomBytes(16).toString('hex');
    const newHash = crypto
      .pbkdf2Sync(String(newPassword).trim(), newSalt, 100000, 32, 'sha256')
      .toString('hex');

    const updatedConfig = {
      salt: newSalt,
      hash: newHash,
      iterations: 100000,
      algorithm: 'pbkdf2-sha256',
      updatedAt: Date.now()
    };
    fs.writeFileSync(AUTH_FILE, JSON.stringify(updatedConfig, null, 2), 'utf-8');

    // Invalidate all other sessions for security; keep only current token
    const sessions = readSessions();
    const updatedSessions: Record<string, any> = {};
    if (currentToken && sessions[currentToken]) {
      updatedSessions[currentToken] = sessions[currentToken];
    }
    writeSessions(updatedSessions);

    res.json({ success: true, message: 'পাসওয়ার্ড সফলভাবে ইনক্রিপ্ট করে আপডেট করা হয়েছে।' });
  });

  // --- Protected Admin Mutation APIs (requireAdminAuth) ---
  app.post('/api/videos', requireAdminAuth, (req, res) => {
    const payload = req.body;
    const hasEmbed = payload && typeof payload.embedUrl === 'string' && payload.embedUrl.trim().length > 0;
    const hasWebsite = payload && typeof payload.websiteUrl === 'string' && payload.websiteUrl.trim().length > 0;
    if (!payload || (!hasEmbed && !hasWebsite)) {
      return res.status(400).json({ success: false, error: 'embedUrl or websiteUrl is required' });
    }

    if (hasEmbed && !isSafeUrl(payload.embedUrl)) {
      return res.status(400).json({ success: false, error: 'Invalid or unsafe embed URL scheme.' });
    }
    if (hasWebsite && !isSafeUrl(payload.websiteUrl)) {
      return res.status(400).json({ success: false, error: 'Invalid or unsafe website URL scheme.' });
    }
    const videos = readVideos();
    const now = Date.now();
    const rawId = typeof payload.id === 'string' && !payload.id.includes('/') && !payload.id.includes('..') ? payload.id.trim() : '';
    const id = rawId || `vid_${now}_${Math.random().toString(36).substring(2, 7)}`;
    const existingIdx = videos.findIndex((v: any) => v.id === id);
    const incomingThumb = typeof payload.thumbnailUrl === 'string' ? payload.thumbnailUrl : '';
    const resolvedThumb =
      incomingThumb.startsWith('/api/videos/') && incomingThumb.endsWith('/thumb') && existingIdx >= 0
        ? (videos[existingIdx].thumbnailUrl || '')
        : incomingThumb;

    if (resolvedThumb && !isSafeThumbnailUrl(resolvedThumb)) {
      return res.status(400).json({ success: false, error: 'Invalid or unsafe thumbnail URL scheme.' });
    }

    const videoObj = {
      id,
      thumbnailUrl: resolvedThumb,
      embedUrl: payload.embedUrl || '',
      websiteUrl: payload.websiteUrl || '',
      title: payload.title || 'Untitled video',
      sourceName: payload.sourceName || 'Marketify',
      duration: payload.duration || '',
      status: payload.status || 'active',
      views: payload.views ?? (existingIdx >= 0 ? videos[existingIdx].views : 0),
      likes: payload.likes ?? (existingIdx >= 0 ? videos[existingIdx].likes : 0),
      commentsCount: 0,
      createdAt: payload.createdAt || (existingIdx >= 0 ? videos[existingIdx].createdAt : now),
      updatedAt: now
    };

    if (existingIdx >= 0) {
      videos[existingIdx] = { ...videos[existingIdx], ...videoObj };
    } else {
      videos.unshift(videoObj);
    }

    writeVideos(videos);
    syncToFirebase(id, videoObj);
    res.json({ success: true, video: videoObj, id });
  });

  const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

  // Soft Delete / Recycle Bin & 30-day Immortality Protection (Admin Protected)
  app.delete('/api/videos/:id', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    const videos = readVideos();
    const target = videos.find((v: any) => v.id === id);

    if (!target) {
      return res.status(404).json({ success: false, error: 'Video not found' });
    }

    const createdTime = target.createdAt || target.updatedAt || 0;
    const ageMs = Date.now() - createdTime;

    // Strict 30-day permanent lock rule
    if (ageMs > THIRTY_DAYS_MS) {
      return res.status(403).json({
        success: false,
        locked: true,
        error: 'নিরাপত্তা সুরক্ষা: এই ভিডিওটি যোগ করার পর ৩০ দিন অতিক্রান্ত হয়েছে। এটি চিরস্থায়ী হয়ে গেছে এবং ফায়ারবেস/ডাটাবেজ থেকে ডিলিট করা নিষিদ্ধ।'
      });
    }

    // Soft delete to Recycle Bin - physical Firebase data is preserved, never destroyed
    target.status = 'trashed';
    target.deletedAt = Date.now();
    target.updatedAt = Date.now();

    writeVideos(videos);
    syncToFirebase(id, target);
    res.json({ success: true, message: 'Moved to 30-day Recycle Bin', video: target });
  });

  app.post('/api/videos/:id/trash', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    const { deletedAt = Date.now() } = req.body || {};
    const videos = readVideos();
    const target = videos.find((v: any) => v.id === id);

    if (!target) {
      return res.status(404).json({ success: false, error: 'Video not found' });
    }

    const createdTime = target.createdAt || target.updatedAt || 0;
    if (Date.now() - createdTime > THIRTY_DAYS_MS) {
      return res.status(403).json({
        success: false,
        locked: true,
        error: 'Permanent lock active: Video is older than 30 days.'
      });
    }

    target.status = 'trashed';
    target.deletedAt = deletedAt;
    target.updatedAt = Date.now();

    writeVideos(videos);
    syncToFirebase(id, target);
    res.json({ success: true, message: 'Video moved to Recycle Bin', video: target });
  });

  app.post('/api/videos/:id/restore', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    const videos = readVideos();
    const target = videos.find((v: any) => v.id === id);

    if (!target) {
      return res.status(404).json({ success: false, error: 'Video not found' });
    }

    target.status = 'active';
    delete target.deletedAt;
    target.updatedAt = Date.now();

    writeVideos(videos);
    syncToFirebase(id, target);
    res.json({ success: true, message: 'Video restored from Recycle Bin', video: target });
  });

  app.post('/api/ads', requireAdminAuth, async (req, res) => {
    const ad = req.body;
    if (!ad || !ad.id) {
      return res.status(400).json({ success: false, error: 'Ad with id is required' });
    }

    const ads = readAds();
    const idx = ads.findIndex((a: any) => a.id === ad.id);
    const updatedAd = { ...ad, updatedAt: Date.now() };

    if (idx >= 0) {
      ads[idx] = { ...ads[idx], ...updatedAd };
    } else {
      ads.push(updatedAd);
    }

    writeAds(ads);
    await syncAdToFirebase(ad.id, updatedAd);
    res.json({ success: true, ad: updatedAd });
  });

  app.delete('/api/ads/:id', requireAdminAuth, async (req, res) => {
    const { id } = req.params;
    const ads = readAds().filter((a: any) => a.id !== id);
    writeAds(ads);
    await deleteAdFromFirebase(id);
    res.json({ success: true });
  });

  // --- Cloudflare R2 Direct Video Upload & Firebase-Synced Settings (Admin Protected) ---
  const R2_CONFIG_FILE = path.join(DATA_DIR, 'r2-config.enc.json');
  const R2_DEFAULT_ENDPOINT = 'https://98fbff60f4f36da6d3bd85d415b76922.r2.cloudflarestorage.com';
  const R2_DEFAULT_BUCKET = 'nxx';
  const R2_DEFAULT_PUBLIC_URL = 'https://pub-d0e99845cc614a69a82afd6a5bba81d6.r2.dev';
  const R2_ALLOWED_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogg', '.mkv']);
  const R2_ALLOWED_MIME = new Set([
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'video/x-matroska',
    'video/ogg',
    'video/x-m4v',
    'application/octet-stream'
  ]);
  const R2_MAX_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

  interface StoredR2Config {
    endpoint?: string;
    bucket?: string;
    publicUrl?: string;
    accessKeyId?: string;
    secretAccessKey?: string;
    updatedAt: number;
  }

  let inMemoryR2Config: StoredR2Config | null = null;
  let lastR2FirebaseSyncAt = 0;

  function encodeRfc3986(str: string): string {
    return encodeURIComponent(str).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  }

  function sha256Hex(data: string): string {
    return crypto.createHash('sha256').update(data).digest('hex');
  }

  function hmacSha256(key: crypto.BinaryLike, data: string): Buffer {
    return crypto.createHmac('sha256', key).update(data).digest();
  }

  function getR2EncryptionKey(): Buffer {
    const envSecret = (process.env.R2_CONFIG_ENC_KEY || '').trim();
    const authCfg = readAuthConfig();
    const secretMaterial = envSecret || `${authCfg.salt}:${authCfg.hash}`;
    return crypto.pbkdf2Sync(secretMaterial, 'mk-r2-vault-v2', 10000, 32, 'sha256');
  }

  function encryptR2Secrets(payload: { accessKeyId?: string; secretAccessKey?: string }, updatedAt: number) {
    const iv = crypto.randomBytes(12);
    const key = getR2EncryptionKey();
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = JSON.stringify(payload);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      v: 2,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: encrypted.toString('base64'),
      updatedAt
    };
  }

  function decryptR2Secrets(blob: any): { accessKeyId?: string; secretAccessKey?: string } | null {
    if (!blob || (blob.v !== 2 && blob.v !== 1) || typeof blob.iv !== 'string' || typeof blob.tag !== 'string' || typeof blob.data !== 'string') {
      return null;
    }
    try {
      const envSecret = (process.env.R2_CONFIG_ENC_KEY || '').trim();
      const authCfg = readAuthConfig();
      const secretMaterial = envSecret || `${authCfg.salt}:${authCfg.hash}`;
      const key = blob.v === 2
        ? getR2EncryptionKey()
        : crypto.scryptSync(secretMaterial, 'mk-r2-vault-v1', 32);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(blob.data, 'base64')),
        decipher.final()
      ]).toString('utf8');
      const parsed = JSON.parse(decrypted);
      if (parsed && typeof parsed === 'object') {
        return {
          accessKeyId: typeof parsed.accessKeyId === 'string' ? parsed.accessKeyId : undefined,
          secretAccessKey: typeof parsed.secretAccessKey === 'string' ? parsed.secretAccessKey : undefined
        };
      }
    } catch {}
    return null;
  }

  function isSafeR2HttpsUrl(raw: string): boolean {
    try {
      const u = new URL(raw);
      if (u.protocol !== 'https:') return false;
      const host = u.hostname.toLowerCase();
      if (!host) return false;
      if (
        host === 'localhost' ||
        host === '0.0.0.0' ||
        host === '::1' ||
        host === '[::1]' ||
        /^127\./.test(host) ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^169\.254\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
      ) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  function isSafeR2Bucket(raw: string): boolean {
    return /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/i.test(raw) && !raw.includes('..');
  }

  function readLocalStoredR2Config(): StoredR2Config {
    if (inMemoryR2Config) return inMemoryR2Config;
    try {
      if (fs.existsSync(R2_CONFIG_FILE)) {
        const raw = JSON.parse(fs.readFileSync(R2_CONFIG_FILE, 'utf-8'));
        const decrypted = decryptR2Secrets(raw?.vault);
        inMemoryR2Config = {
          endpoint: typeof raw?.endpoint === 'string' ? raw.endpoint : undefined,
          bucket: typeof raw?.bucket === 'string' ? raw.bucket : undefined,
          publicUrl: typeof raw?.publicUrl === 'string' ? raw.publicUrl : undefined,
          accessKeyId: decrypted?.accessKeyId,
          secretAccessKey: decrypted?.secretAccessKey,
          updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : 0
        };
        return inMemoryR2Config;
      }
    } catch {}
    inMemoryR2Config = { updatedAt: 0 };
    return inMemoryR2Config;
  }

  function writeLocalStoredR2Config(cfg: StoredR2Config) {
    inMemoryR2Config = cfg;
    const vault = encryptR2Secrets(
      { accessKeyId: cfg.accessKeyId || '', secretAccessKey: cfg.secretAccessKey || '' },
      cfg.updatedAt
    );
    const diskPayload = {
      endpoint: cfg.endpoint || '',
      bucket: cfg.bucket || '',
      publicUrl: cfg.publicUrl || '',
      vault,
      updatedAt: cfg.updatedAt
    };
    try {
      fs.writeFileSync(R2_CONFIG_FILE, JSON.stringify(diskPayload, null, 2), 'utf-8');
    } catch {}
    return vault;
  }

  async function syncR2ConfigToFirebase(cfg: StoredR2Config, vault: any): Promise<boolean> {
    const publicPayload = JSON.stringify({
      endpoint: cfg.endpoint || '',
      bucket: cfg.bucket || '',
      publicUrl: cfg.publicUrl || '',
      updatedAt: cfg.updatedAt
    });
    const vaultPayload = JSON.stringify(vault);

    const results = await Promise.allSettled(
      RTDB_ENDPOINTS.map(async (base) => {
        const [pRes, vRes] = await Promise.all([
          fetch(`${base}/settings/r2Config.json`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: publicPayload
          }),
          fetch(`${base}/settings/r2Vault.json`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: vaultPayload
          })
        ]);
        return pRes.ok && vRes.ok;
      })
    );
    return results.some((r) => r.status === 'fulfilled' && r.value === true);
  }

  async function syncR2ConfigFromFirebase(force = false): Promise<StoredR2Config> {
    const current = readLocalStoredR2Config();
    if (!force && Date.now() - lastR2FirebaseSyncAt < 10000) {
      return current;
    }
    lastR2FirebaseSyncAt = Date.now();

    let bestPublic: { endpoint?: string; bucket?: string; publicUrl?: string; updatedAt: number } | null = null;
    let bestVault: any = null;

    await Promise.allSettled(
      RTDB_ENDPOINTS.map(async (base) => {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 6000);
          const [pRes, vRes] = await Promise.all([
            fetch(`${base}/settings/r2Config.json`, { signal: controller.signal }),
            fetch(`${base}/settings/r2Vault.json`, { signal: controller.signal })
          ]).finally(() => clearTimeout(timer));

          if (pRes.ok) {
            const pData = await pRes.json();
            if (pData && typeof pData === 'object') {
              const t = typeof pData.updatedAt === 'number' ? pData.updatedAt : 0;
              if (!bestPublic || t >= bestPublic.updatedAt) {
                bestPublic = {
                  endpoint: typeof pData.endpoint === 'string' && pData.endpoint.trim() ? pData.endpoint.trim() : undefined,
                  bucket: typeof pData.bucket === 'string' && pData.bucket.trim() ? pData.bucket.trim() : undefined,
                  publicUrl: typeof pData.publicUrl === 'string' && pData.publicUrl.trim() ? pData.publicUrl.trim() : undefined,
                  updatedAt: t
                };
              }
            }
          }

          if (vRes.ok) {
            const vData = await vRes.json();
            if (vData && typeof vData === 'object' && (vData.v === 2 || vData.v === 1)) {
              const t = typeof vData.updatedAt === 'number' ? vData.updatedAt : 0;
              if (!bestVault || t >= (bestVault.updatedAt || 0)) {
                bestVault = vData;
              }
            }
          }
        } catch {}
      })
    );

    const next: StoredR2Config = { ...current };
    let changed = false;

    if (bestPublic && (bestPublic as any).updatedAt >= (current.updatedAt || 0)) {
      const bp = bestPublic as { endpoint?: string; bucket?: string; publicUrl?: string; updatedAt: number };
      if (bp.endpoint && isSafeR2HttpsUrl(bp.endpoint)) next.endpoint = bp.endpoint.replace(/\/+$/, '');
      if (bp.bucket && isSafeR2Bucket(bp.bucket)) next.bucket = bp.bucket;
      if (bp.publicUrl && isSafeR2HttpsUrl(bp.publicUrl)) next.publicUrl = bp.publicUrl.replace(/\/+$/, '');
      next.updatedAt = Math.max(next.updatedAt || 0, bp.updatedAt);
      changed = true;
    }

    if (bestVault && (bestVault.updatedAt || 0) >= (current.updatedAt || 0)) {
      const dec = decryptR2Secrets(bestVault);
      if (dec) {
        if (dec.accessKeyId) next.accessKeyId = dec.accessKeyId;
        if (dec.secretAccessKey) next.secretAccessKey = dec.secretAccessKey;
        next.updatedAt = Math.max(next.updatedAt || 0, bestVault.updatedAt || 0);
        changed = true;
      }
    }

    if (changed) {
      writeLocalStoredR2Config(next);
    }
    return next;
  }

  function getR2Config() {
    const stored = readLocalStoredR2Config();
    const endpoint = (stored.endpoint || process.env.R2_ENDPOINT || R2_DEFAULT_ENDPOINT).trim().replace(/\/+$/, '');
    const accessKeyId = (stored.accessKeyId || process.env.R2_ACCESS_KEY_ID || '').trim();
    const secretAccessKey = (stored.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY || '').trim();
    const bucket = (stored.bucket || process.env.R2_BUCKET_NAME || R2_DEFAULT_BUCKET).trim();
    const publicUrl = (stored.publicUrl || process.env.R2_PUBLIC_URL || R2_DEFAULT_PUBLIC_URL).trim().replace(/\/+$/, '');

    const missing: string[] = [];
    if (!endpoint) missing.push('R2_ENDPOINT');
    if (!bucket) missing.push('R2_BUCKET_NAME');
    if (!accessKeyId) missing.push('R2_ACCESS_KEY_ID');
    if (!secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');
    if (!publicUrl) missing.push('R2_PUBLIC_URL');

    return {
      configured: missing.length === 0,
      missing,
      endpoint,
      accessKeyId,
      secretAccessKey,
      bucket,
      publicUrl,
      updatedAt: stored.updatedAt || 0
    };
  }

  function maskSecret(val: string): string {
    if (!val) return '';
    if (val.length <= 8) return '••••••••';
    return `${val.slice(0, 4)}••••••••${val.slice(-4)}`;
  }

  function createR2PresignedUrl(params: {
    method: 'PUT' | 'GET' | 'HEAD';
    endpoint: string;
    bucket: string;
    key?: string;
    accessKeyId: string;
    secretAccessKey: string;
    contentType?: string;
    queryExtra?: Array<[string, string]>;
    expiresSeconds?: number;
  }): string {
    const parsedEndpoint = new URL(params.endpoint);
    if (parsedEndpoint.protocol !== 'https:') {
      throw new Error('R2_ENDPOINT must use https://');
    }
    const host = parsedEndpoint.host;
    const region = 'auto';
    const service = 's3';
    const expires = params.expiresSeconds || 900;
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const keyParts = params.key ? params.key.split('/') : [];
    const canonicalUri = '/' + [params.bucket, ...keyParts].map(encodeRfc3986).join('/');

    const headerMap: Record<string, string> = { host };
    if (params.contentType) headerMap['content-type'] = params.contentType;
    const headerKeys = Object.keys(headerMap).sort();
    const canonicalHeaders = headerKeys.map((k) => `${k}:${headerMap[k]}\n`).join('');
    const signedHeaders = headerKeys.join(';');

    const rawQueryPairs: Array<[string, string]> = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${params.accessKeyId}/${credentialScope}`],
      ['X-Amz-Date', amzDate],
      ['X-Amz-Expires', String(expires)],
      ['X-Amz-SignedHeaders', signedHeaders],
      ...(params.queryExtra || [])
    ];
    const queryPairs = rawQueryPairs.sort((a, b) => a[0].localeCompare(b[0]));

    const canonicalQuery = queryPairs
      .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
      .join('&');

    const canonicalRequest = [
      params.method,
      canonicalUri,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      'UNSIGNED-PAYLOAD'
    ].join('\n');

    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest)
    ].join('\n');

    const kDate = hmacSha256('AWS4' + params.secretAccessKey, dateStamp);
    const kRegion = hmacSha256(kDate, region);
    const kService = hmacSha256(kRegion, service);
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    return `${parsedEndpoint.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  }

  // Initial background pull of Firebase-synced R2 settings
  syncR2ConfigFromFirebase(true).catch(() => {});

  app.get('/api/r2/status', requireAdminAuth, async (_req, res) => {
    await syncR2ConfigFromFirebase().catch(() => {});
    const cfg = getR2Config();
    res.json({
      success: true,
      configured: cfg.configured,
      missing: cfg.missing,
      bucket: cfg.configured ? cfg.bucket : undefined
    });
  });

  app.get('/api/r2/config', requireAdminAuth, async (_req, res) => {
    await syncR2ConfigFromFirebase(true).catch(() => {});
    const cfg = getR2Config();
    res.json({
      success: true,
      configured: cfg.configured,
      missing: cfg.missing,
      endpoint: cfg.endpoint,
      bucket: cfg.bucket,
      publicUrl: cfg.publicUrl,
      hasAccessKey: Boolean(cfg.accessKeyId),
      hasSecretKey: Boolean(cfg.secretAccessKey),
      accessKeyMasked: maskSecret(cfg.accessKeyId),
      updatedAt: cfg.updatedAt
    });
  });

  app.post('/api/r2/config', requireAdminAuth, async (req, res) => {
    try {
      const body = req.body || {};
      const existing = readLocalStoredR2Config();
      const envFallback = getR2Config();

      const nextEndpoint = typeof body.endpoint === 'string' && body.endpoint.trim()
        ? body.endpoint.trim().replace(/\/+$/, '')
        : envFallback.endpoint;
      const nextBucket = typeof body.bucket === 'string' && body.bucket.trim()
        ? body.bucket.trim()
        : envFallback.bucket;
      const nextPublicUrl = typeof body.publicUrl === 'string' && body.publicUrl.trim()
        ? body.publicUrl.trim().replace(/\/+$/, '')
        : envFallback.publicUrl;

      if (!isSafeR2HttpsUrl(nextEndpoint)) {
        return res.status(400).json({ success: false, error: 'সঠিক https:// R2 Endpoint URL দিন।' });
      }
      if (!isSafeR2HttpsUrl(nextPublicUrl)) {
        return res.status(400).json({ success: false, error: 'সঠিক https:// R2 Public URL দিন।' });
      }
      if (!isSafeR2Bucket(nextBucket)) {
        return res.status(400).json({ success: false, error: 'সঠিক Bucket Name দিন (শুধু অক্ষর, সংখ্যা, - বা .)।' });
      }

      const incomingAccessKey = typeof body.accessKeyId === 'string' ? body.accessKeyId.trim() : '';
      const incomingSecretKey = typeof body.secretAccessKey === 'string' ? body.secretAccessKey.trim() : '';

      if (incomingAccessKey && !/^[a-f0-9]{32}$/i.test(incomingAccessKey)) {
        return res.status(400).json({
          success: false,
          error: `Access Key ID সঠিক নয় (${incomingAccessKey.length} অক্ষর)। Cloudflare R2 Access Key ID ৩২ অক্ষরের হয়—পুরোটা কপি করে দিন।`
        });
      }
      if (incomingSecretKey && !/^[a-f0-9]{64}$/i.test(incomingSecretKey)) {
        return res.status(400).json({
          success: false,
          error: `Secret Access Key সঠিক নয় (${incomingSecretKey.length} অক্ষর)। Cloudflare R2 Secret Access Key ৬৪ অক্ষরের হয়—পুরোটা কপি করে দিন।`
        });
      }

      const updated: StoredR2Config = {
        endpoint: nextEndpoint,
        bucket: nextBucket,
        publicUrl: nextPublicUrl,
        accessKeyId: incomingAccessKey || existing.accessKeyId || process.env.R2_ACCESS_KEY_ID || '',
        secretAccessKey: incomingSecretKey || existing.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY || '',
        updatedAt: Date.now()
      };

      const vault = writeLocalStoredR2Config(updated);
      const syncedFirebase = await syncR2ConfigToFirebase(updated, vault);
      const activeCfg = getR2Config();

      return res.json({
        success: true,
        syncedFirebase,
        configured: activeCfg.configured,
        missing: activeCfg.missing,
        endpoint: activeCfg.endpoint,
        bucket: activeCfg.bucket,
        publicUrl: activeCfg.publicUrl,
        hasAccessKey: Boolean(activeCfg.accessKeyId),
        hasSecretKey: Boolean(activeCfg.secretAccessKey),
        accessKeyMasked: maskSecret(activeCfg.accessKeyId),
        updatedAt: activeCfg.updatedAt
      });
    } catch {
      return res.status(500).json({
        success: false,
        error: 'Cloudflare R2 সেটিংস সংরক্ষণ করতে সমস্যা হয়েছে।'
      });
    }
  });

  app.post('/api/r2/test', requireAdminAuth, async (_req, res) => {
    try {
      await syncR2ConfigFromFirebase().catch(() => {});
      const cfg = getR2Config();
      if (!cfg.configured) {
        return res.status(400).json({
          success: false,
          error: `সেটিংস অসম্পূর্ণ (${cfg.missing.join(', ')})।`
        });
      }
      if (!isSafeR2HttpsUrl(cfg.endpoint) || !isSafeR2Bucket(cfg.bucket)) {
        return res.status(400).json({ success: false, error: 'অবৈধ Endpoint বা Bucket Name।' });
      }

      const listUrl = createR2PresignedUrl({
        method: 'GET',
        endpoint: cfg.endpoint,
        bucket: cfg.bucket,
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
        queryExtra: [['list-type', '2'], ['max-keys', '1']],
        expiresSeconds: 120
      });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const testRes = await fetch(listUrl, { signal: controller.signal }).finally(() => clearTimeout(timer));

      if (!testRes.ok) {
        return res.status(400).json({
          success: false,
          error: `সংযোগ ব্যর্থ হয়েছে (Status ${testRes.status})। Access Key, Secret Key বা Bucket Name যাচাই করুন।`
        });
      }

      return res.json({
        success: true,
        message: `✓ Cloudflare R2 (${cfg.bucket}) এর সাথে সফলভাবে সংযোগ হয়েছে!`
      });
    } catch {
      return res.status(500).json({
        success: false,
        error: 'Cloudflare R2 সংযোগ পরীক্ষা ব্যর্থ হয়েছে।'
      });
    }
  });

  app.post('/api/r2/presign', requireAdminAuth, async (req, res) => {
    try {
      await syncR2ConfigFromFirebase().catch(() => {});
      const cfg = getR2Config();
      if (!cfg.configured) {
        return res.status(503).json({
          success: false,
          error: `Cloudflare R2 কনফিগার করা নেই (${cfg.missing.join(', ')})। Settings পেজে সেট করুন।`
        });
      }

      if (!isSafeR2HttpsUrl(cfg.endpoint) || !isSafeR2HttpsUrl(cfg.publicUrl) || !isSafeR2Bucket(cfg.bucket)) {
        return res.status(500).json({
          success: false,
          error: 'Cloudflare R2 কনফিগারেশন সঠিক নয়।'
        });
      }

      const { filename, contentType, size } = req.body || {};
      if (!filename || typeof filename !== 'string') {
        return res.status(400).json({ success: false, error: 'ভিডিও ফাইলের নাম আবশ্যক।' });
      }

      const rawExt = path.extname(filename.trim()).toLowerCase();
      const safeExt = R2_ALLOWED_EXTS.has(rawExt) ? rawExt : '.mp4';

      const numericSize = Number(size);
      if (!Number.isFinite(numericSize) || numericSize <= 0) {
        return res.status(400).json({ success: false, error: 'সঠিক ভিডিও ফাইল নির্বাচন করুন।' });
      }
      if (numericSize > R2_MAX_BYTES) {
        return res.status(400).json({ success: false, error: 'ভিডিও ফাইল সর্বোচ্চ ২ GB হতে পারবে।' });
      }

      const rawMime = typeof contentType === 'string' ? contentType.trim().toLowerCase() : '';
      const fallbackMimeByExt: Record<string, string> = {
        '.mp4': 'video/mp4',
        '.m4v': 'video/mp4',
        '.webm': 'video/webm',
        '.mov': 'video/quicktime',
        '.ogg': 'video/ogg',
        '.mkv': 'video/x-matroska'
      };
      const safeMime = R2_ALLOWED_MIME.has(rawMime)
        ? rawMime
        : (fallbackMimeByExt[safeExt] || 'video/mp4');

      const key = `Vid/${Date.now()}_${crypto.randomBytes(6).toString('hex')}${safeExt}`;
      const uploadUrl = createR2PresignedUrl({
        method: 'PUT',
        endpoint: cfg.endpoint,
        bucket: cfg.bucket,
        key,
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
        contentType: safeMime,
        expiresSeconds: 900
      });

      const publicUrl = `${cfg.publicUrl}/${key}`;
      return res.json({
        success: true,
        uploadUrl,
        publicUrl,
        contentType: safeMime,
        key
      });
    } catch {
      return res.status(500).json({
        success: false,
        error: 'Cloudflare R2 আপলোড লিংক তৈরি করতে সমস্যা হয়েছে।'
      });
    }
  });

  // --- Dual Firebase Sync & Status API (Admin Protected) ---
  app.post('/api/admin/dual-sync', requireAdminAuth, async (_req, res) => {
    try {
      // First union-merge across all 3 Firebases + local so zero videos are ever lost
      const videos = await syncFromFirebase(true);
      const ads = readAds();

      // Ensure both Firebase instances receive the complete video & ads state
      const videoMap: Record<string, any> = {};
      videos.forEach((v: any) => {
        if (v && v.id) videoMap[v.id] = v;
      });

      const adsMap: Record<string, any> = {};
      ads.forEach((a: any) => {
        if (a && a.id) adsMap[a.id] = a;
      });

      const results = await Promise.allSettled(
        RTDB_ENDPOINTS.map(async (endpoint) => {
          const vRes = await fetch(`${endpoint}/videos.json`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(videoMap)
          });
          const aRes = await fetch(`${endpoint}/ads.json`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(adsMap)
          });
          return { endpoint, videosOk: vRes.ok, adsOk: aRes.ok };
        })
      );

      res.json({
        success: true,
        message: 'Multi Firebase synchronization & Dedicated Cloud Backup completed successfully',
        syncedVideos: videos.length,
        syncedAds: ads.length,
        endpoints: RTDB_ENDPOINTS,
        results
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: 'Internal server error during synchronization' });
    }
  });

  // --- App Download / Install Analytics ---
  const readAnalytics = () => {
    try {
      if (fs.existsSync(ANALYTICS_FILE)) {
        return JSON.parse(fs.readFileSync(ANALYTICS_FILE, 'utf-8'));
      }
    } catch {}
    return { appInstalls: 0, lastInstalledAt: 0 };
  };

  const writeAnalytics = (data: any) => {
    try {
      fs.writeFileSync(ANALYTICS_FILE, JSON.stringify(data, null, 2), 'utf-8');
    } catch {}
  };

  app.post('/api/analytics/app-install', (req, res) => {
    const data = readAnalytics();
    data.appInstalls = (data.appInstalls || 0) + 1;
    data.lastInstalledAt = Date.now();
    writeAnalytics(data);

    try {
      RTDB_ENDPOINTS.forEach((endpoint) => {
        fetch(`${endpoint}/analytics/appInstalls.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data.appInstalls)
        }).catch(() => {});
      });
    } catch {}

    res.json({ success: true, count: data.appInstalls });
  });

  app.get('/api/analytics/stats', (req, res) => {
    const data = readAnalytics();
    res.json({ success: true, stats: data });
  });

  // --- Vite Middleware / Static Serving ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Live Server running on http://localhost:${PORT}`);
  });
}

startServer();
