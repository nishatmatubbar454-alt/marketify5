interface WorkerAssetsBinding {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  ASSETS: WorkerAssetsBinding;
  R2_ENDPOINT?: string;
  R2_BUCKET_NAME?: string;
  R2_PUBLIC_URL?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_CONFIG_ENC_KEY?: string;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
}

interface StoredR2Config {
  endpoint?: string;
  bucket?: string;
  publicUrl?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  updatedAt: number;
}

interface EncryptedVault {
  v: number;
  iv: string;
  tag: string;
  data: string;
  updatedAt: number;
}

const RTDB_ENDPOINTS = [
  'https://maka-bfd59-default-rtdb.firebaseio.com',
  'https://himrw-fae65-default-rtdb.firebaseio.com',
  'https://backup-markitify-default-rtdb.firebaseio.com'
];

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

// Matches the existing server.ts PBKDF2-SHA256 admin hash (no plaintext password stored)
const DEFAULT_ADMIN_SALT = 'mk_sec_7459ded438aa25c4';
const DEFAULT_ADMIN_HASH = '8cb9c52c2824bdf301e10be312b2e87b15d331d996b260b6b2fd981beaf1be26';
const DEFAULT_ADMIN_ITERATIONS = 100000;

const enc = new TextEncoder();
const dec = new TextDecoder();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(enc.encode(text)));
  return bytesToHex(new Uint8Array(digest));
}

async function hmacSha256Bytes(key: ArrayBuffer | Uint8Array, data: string): Promise<Uint8Array> {
  const keyBuf = key instanceof Uint8Array ? toArrayBuffer(key) : key;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBuf,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, toArrayBuffer(enc.encode(data)));
  return new Uint8Array(sig);
}

async function pbkdf2Hex(password: string, salt: string, iterations: number): Promise<string> {
  const baseKey = await crypto.subtle.importKey('raw', toArrayBuffer(enc.encode(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: toArrayBuffer(enc.encode(salt)), iterations, hash: 'SHA-256' },
    baseKey,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

async function verifyAdminPassword(password: string, env: Env): Promise<boolean> {
  const clean = (password || '').trim();
  if (!clean) return false;

  const envPass = (env.ADMIN_PASSWORD || '').trim();
  if (envPass) {
    return timingSafeEqualStr(clean, envPass);
  }

  const candidateHash = await pbkdf2Hex(clean.toUpperCase(), DEFAULT_ADMIN_SALT, DEFAULT_ADMIN_ITERATIONS);
  return timingSafeEqualStr(candidateHash, DEFAULT_ADMIN_HASH);
}

function getSessionSecret(env: Env): string {
  return (env.SESSION_SECRET || env.R2_CONFIG_ENC_KEY || `${DEFAULT_ADMIN_SALT}:${DEFAULT_ADMIN_HASH}`).trim();
}

async function createSessionToken(env: Env): Promise<string> {
  const exp = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const payload = `mk_w_${exp}`;
  const sig = bytesToHex(await hmacSha256Bytes(enc.encode(getSessionSecret(env)), payload));
  return `${payload}.${sig}`;
}

async function verifySessionToken(request: Request, env: Env): Promise<boolean> {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim() || (request.headers.get('x-admin-token') || '').trim();
  if (!token || !token.startsWith('mk_w_')) return false;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const exp = Number(payload.slice(5));
  if (!Number.isFinite(exp) || exp <= Date.now()) return false;
  const expectedSig = bytesToHex(await hmacSha256Bytes(enc.encode(getSessionSecret(env)), payload));
  return timingSafeEqualStr(sig, expectedSig);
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

function maskSecret(val: string): string {
  if (!val) return '';
  if (val.length <= 8) return '••••••••';
  return `${val.slice(0, 4)}••••••••${val.slice(-4)}`;
}

async function deriveVaultAesKey(env: Env): Promise<CryptoKey> {
  const secretMaterial = (env.R2_CONFIG_ENC_KEY || `${DEFAULT_ADMIN_SALT}:${DEFAULT_ADMIN_HASH}`).trim();
  const baseKey = await crypto.subtle.importKey('raw', toArrayBuffer(enc.encode(secretMaterial)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: toArrayBuffer(enc.encode('mk-r2-vault-v2')), iterations: 10000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptR2Vault(
  payload: { accessKeyId?: string; secretAccessKey?: string },
  updatedAt: number,
  env: Env
): Promise<EncryptedVault> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveVaultAesKey(env);
  const cipherBuf = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(enc.encode(JSON.stringify(payload))))
  );
  const tagStart = cipherBuf.length - 16;
  const dataBytes = cipherBuf.slice(0, tagStart);
  const tagBytes = cipherBuf.slice(tagStart);
  return {
    v: 2,
    iv: bytesToBase64(iv),
    tag: bytesToBase64(tagBytes),
    data: bytesToBase64(dataBytes),
    updatedAt
  };
}

async function decryptR2Vault(
  blob: unknown,
  env: Env
): Promise<{ accessKeyId?: string; secretAccessKey?: string } | null> {
  if (!blob || typeof blob !== 'object') return null;
  const b = blob as Partial<EncryptedVault>;
  if (b.v !== 2 || typeof b.iv !== 'string' || typeof b.tag !== 'string' || typeof b.data !== 'string') {
    return null;
  }
  try {
    const iv = base64ToBytes(b.iv);
    const dataBytes = base64ToBytes(b.data);
    const tagBytes = base64ToBytes(b.tag);
    const combined = new Uint8Array(dataBytes.length + tagBytes.length);
    combined.set(dataBytes, 0);
    combined.set(tagBytes, dataBytes.length);
    const key = await deriveVaultAesKey(env);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(combined)
    );
    const parsed = JSON.parse(dec.decode(plainBuf)) as { accessKeyId?: string; secretAccessKey?: string };
    return {
      accessKeyId: typeof parsed.accessKeyId === 'string' ? parsed.accessKeyId : undefined,
      secretAccessKey: typeof parsed.secretAccessKey === 'string' ? parsed.secretAccessKey : undefined
    };
  } catch {
    return null;
  }
}

async function pullR2ConfigFromFirebase(env: Env): Promise<StoredR2Config> {
  let bestPublic: { endpoint?: string; bucket?: string; publicUrl?: string; updatedAt: number } | null = null;
  let bestVault: EncryptedVault | null = null;

  await Promise.allSettled(
    RTDB_ENDPOINTS.map(async (base) => {
      const [pRes, vRes] = await Promise.all([
        fetch(`${base}/settings/r2Config.json`),
        fetch(`${base}/settings/r2Vault.json`)
      ]);
      if (pRes.ok) {
        const pData = (await pRes.json()) as Record<string, unknown> | null;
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
        const vData = (await vRes.json()) as Partial<EncryptedVault> | null;
        if (vData && typeof vData === 'object' && vData.v === 2) {
          const t = typeof vData.updatedAt === 'number' ? vData.updatedAt : 0;
          if (!bestVault || t >= (bestVault.updatedAt || 0)) {
            bestVault = vData as EncryptedVault;
          }
        }
      }
    })
  );

  const cfg: StoredR2Config = { updatedAt: 0 };
  if (bestPublic) {
    const bp = bestPublic as { endpoint?: string; bucket?: string; publicUrl?: string; updatedAt: number };
    if (bp.endpoint && isSafeR2HttpsUrl(bp.endpoint)) cfg.endpoint = bp.endpoint.replace(/\/+$/, '');
    if (bp.bucket && isSafeR2Bucket(bp.bucket)) cfg.bucket = bp.bucket;
    if (bp.publicUrl && isSafeR2HttpsUrl(bp.publicUrl)) cfg.publicUrl = bp.publicUrl.replace(/\/+$/, '');
    cfg.updatedAt = Math.max(cfg.updatedAt, bp.updatedAt);
  }
  if (bestVault) {
    const decrypted = await decryptR2Vault(bestVault, env);
    if (decrypted) {
      if (decrypted.accessKeyId) cfg.accessKeyId = decrypted.accessKeyId;
      if (decrypted.secretAccessKey) cfg.secretAccessKey = decrypted.secretAccessKey;
      cfg.updatedAt = Math.max(cfg.updatedAt, (bestVault as EncryptedVault).updatedAt || 0);
    }
  }
  return cfg;
}

async function resolveActiveR2Config(env: Env) {
  const stored = await pullR2ConfigFromFirebase(env);
  const endpoint = (stored.endpoint || env.R2_ENDPOINT || R2_DEFAULT_ENDPOINT).trim().replace(/\/+$/, '');
  const bucket = (stored.bucket || env.R2_BUCKET_NAME || R2_DEFAULT_BUCKET).trim();
  const publicUrl = (stored.publicUrl || env.R2_PUBLIC_URL || R2_DEFAULT_PUBLIC_URL).trim().replace(/\/+$/, '');
  const accessKeyId = (stored.accessKeyId || env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (stored.secretAccessKey || env.R2_SECRET_ACCESS_KEY || '').trim();

  const missing: string[] = [];
  if (!endpoint) missing.push('R2_ENDPOINT');
  if (!bucket) missing.push('R2_BUCKET_NAME');
  if (!publicUrl) missing.push('R2_PUBLIC_URL');
  if (!accessKeyId) missing.push('R2_ACCESS_KEY_ID');
  if (!secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');

  return {
    configured: missing.length === 0,
    missing,
    endpoint,
    bucket,
    publicUrl,
    accessKeyId,
    secretAccessKey,
    updatedAt: stored.updatedAt
  };
}

async function pushR2ConfigToFirebase(cfg: StoredR2Config, vault: EncryptedVault): Promise<boolean> {
  const publicBody = JSON.stringify({
    endpoint: cfg.endpoint || '',
    bucket: cfg.bucket || '',
    publicUrl: cfg.publicUrl || '',
    updatedAt: cfg.updatedAt
  });
  const vaultBody = JSON.stringify(vault);

  const results = await Promise.allSettled(
    RTDB_ENDPOINTS.map(async (base) => {
      const [pRes, vRes] = await Promise.all([
        fetch(`${base}/settings/r2Config.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: publicBody
        }),
        fetch(`${base}/settings/r2Vault.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: vaultBody
        })
      ]);
      return pRes.ok && vRes.ok;
    })
  );
  return results.some((r) => r.status === 'fulfilled' && r.value === true);
}

async function createR2PresignedUrl(params: {
  method: 'PUT' | 'GET';
  endpoint: string;
  bucket: string;
  key?: string;
  accessKeyId: string;
  secretAccessKey: string;
  contentType?: string;
  queryExtra?: Array<[string, string]>;
  expiresSeconds?: number;
}): Promise<string> {
  const parsed = new URL(params.endpoint);
  if (parsed.protocol !== 'https:') {
    throw new Error('Endpoint must be https://');
  }
  const host = parsed.host;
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
  const canonicalQuery = queryPairs.map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`).join('&');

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
    await sha256Hex(canonicalRequest)
  ].join('\n');

  const kDate = await hmacSha256Bytes(enc.encode(`AWS4${params.secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256Bytes(kDate, region);
  const kService = await hmacSha256Bytes(kRegion, service);
  const kSigning = await hmacSha256Bytes(kService, 'aws4_request');
  const signature = bytesToHex(await hmacSha256Bytes(kSigning, stringToSign));

  return `${parsed.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (!pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    // --- Auth Routes ---
    if (pathname === '/api/auth/login' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as { password?: string } | null;
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!password) {
        return jsonResponse({ success: false, error: 'Password is required' }, 400);
      }
      const ok = await verifyAdminPassword(password, env);
      if (!ok) {
        return jsonResponse({ success: false, error: 'ভুল পাসওয়ার্ড! অ্যাক্সেস প্রত্যাখ্যাত।' }, 401);
      }
      const token = await createSessionToken(env);
      return jsonResponse({
        success: true,
        token,
        session: { role: 'admin', name: 'Administrator' }
      });
    }

    if (pathname === '/api/auth/verify' && request.method === 'POST') {
      const valid = await verifySessionToken(request, env);
      if (!valid) return jsonResponse({ success: false, valid: false }, 401);
      return jsonResponse({ success: true, valid: true, session: { role: 'admin', name: 'Administrator' } });
    }

    if (pathname === '/api/auth/logout' && request.method === 'POST') {
      return jsonResponse({ success: true });
    }

    // --- R2 Admin-Protected Routes ---
    if (pathname.startsWith('/api/r2/')) {
      const authorized = await verifySessionToken(request, env);
      if (!authorized) {
        return jsonResponse({
          success: false,
          error: 'সেশন মেয়াদোত্তীর্ণ। দয়া করে অ্যাডমিন প্যানেল থেকে একবার লগআউট করে আবার লগইন করুন।'
        }, 401);
      }

      if (pathname === '/api/r2/status' && request.method === 'GET') {
        const cfg = await resolveActiveR2Config(env);
        return jsonResponse({
          success: true,
          configured: cfg.configured,
          missing: cfg.missing,
          bucket: cfg.configured ? cfg.bucket : undefined
        });
      }

      if (pathname === '/api/r2/config' && request.method === 'GET') {
        const cfg = await resolveActiveR2Config(env);
        return jsonResponse({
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
      }

      if (pathname === '/api/r2/config' && request.method === 'POST') {
        try {
          const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
          const current = await resolveActiveR2Config(env);

          const nextEndpoint = typeof body.endpoint === 'string' && body.endpoint.trim()
            ? body.endpoint.trim().replace(/\/+$/, '')
            : current.endpoint;
          const nextBucket = typeof body.bucket === 'string' && body.bucket.trim()
            ? body.bucket.trim()
            : current.bucket;
          const nextPublicUrl = typeof body.publicUrl === 'string' && body.publicUrl.trim()
            ? body.publicUrl.trim().replace(/\/+$/, '')
            : current.publicUrl;

          if (!isSafeR2HttpsUrl(nextEndpoint)) {
            return jsonResponse({ success: false, error: 'সঠিক https:// R2 Endpoint URL দিন।' }, 400);
          }
          if (!isSafeR2HttpsUrl(nextPublicUrl)) {
            return jsonResponse({ success: false, error: 'সঠিক https:// R2 Public URL দিন।' }, 400);
          }
          if (!isSafeR2Bucket(nextBucket)) {
            return jsonResponse({ success: false, error: 'সঠিক Bucket Name দিন।' }, 400);
          }

          const incomingAk = typeof body.accessKeyId === 'string' ? body.accessKeyId.trim() : '';
          const incomingSk = typeof body.secretAccessKey === 'string' ? body.secretAccessKey.trim() : '';

          if (incomingAk && !/^[a-f0-9]{32}$/i.test(incomingAk)) {
            return jsonResponse({
              success: false,
              error: `Access Key ID সঠিক নয় (${incomingAk.length} অক্ষর)। Cloudflare R2 Access Key ID ৩২ অক্ষরের হয়—পুরোটা কপি করে দিন।`
            }, 400);
          }
          if (incomingSk && !/^[a-f0-9]{64}$/i.test(incomingSk)) {
            return jsonResponse({
              success: false,
              error: `Secret Access Key সঠিক নয় (${incomingSk.length} অক্ষর)। Cloudflare R2 Secret Access Key ৬৪ অক্ষরের হয়—পুরোটা কপি করে দিন।`
            }, 400);
          }

          const updated: StoredR2Config = {
            endpoint: nextEndpoint,
            bucket: nextBucket,
            publicUrl: nextPublicUrl,
            accessKeyId: incomingAk || current.accessKeyId,
            secretAccessKey: incomingSk || current.secretAccessKey,
            updatedAt: Date.now()
          };

          const vault = await encryptR2Vault(
            { accessKeyId: updated.accessKeyId, secretAccessKey: updated.secretAccessKey },
            updated.updatedAt,
            env
          );
          const syncedFirebase = await pushR2ConfigToFirebase(updated, vault);

          const missing: string[] = [];
          if (!updated.accessKeyId) missing.push('R2_ACCESS_KEY_ID');
          if (!updated.secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');

          return jsonResponse({
            success: true,
            syncedFirebase,
            configured: missing.length === 0,
            missing,
            endpoint: updated.endpoint,
            bucket: updated.bucket,
            publicUrl: updated.publicUrl,
            hasAccessKey: Boolean(updated.accessKeyId),
            hasSecretKey: Boolean(updated.secretAccessKey),
            accessKeyMasked: maskSecret(updated.accessKeyId || ''),
            updatedAt: updated.updatedAt
          });
        } catch {
          return jsonResponse({ success: false, error: 'Cloudflare R2 সেটিংস সংরক্ষণ করতে সমস্যা হয়েছে।' }, 500);
        }
      }

      if (pathname === '/api/r2/test' && request.method === 'POST') {
        try {
          const cfg = await resolveActiveR2Config(env);
          if (!cfg.configured) {
            return jsonResponse({ success: false, error: `সেটিংস অসম্পূর্ণ (${cfg.missing.join(', ')})।` }, 400);
          }
          const testUrl = await createR2PresignedUrl({
            method: 'GET',
            endpoint: cfg.endpoint,
            bucket: cfg.bucket,
            accessKeyId: cfg.accessKeyId,
            secretAccessKey: cfg.secretAccessKey,
            queryExtra: [['list-type', '2'], ['max-keys', '1']],
            expiresSeconds: 120
          });
          const res = await fetch(testUrl);
          if (!res.ok) {
            return jsonResponse({
              success: false,
              error: `সংযোগ ব্যর্থ হয়েছে (Status ${res.status})। Access Key, Secret Key বা Bucket Name যাচাই করুন।`
            }, 400);
          }
          return jsonResponse({
            success: true,
            message: `✓ Cloudflare R2 (${cfg.bucket}) এর সাথে সফলভাবে সংযোগ হয়েছে!`
          });
        } catch {
          return jsonResponse({ success: false, error: 'Cloudflare R2 সংযোগ পরীক্ষা ব্যর্থ হয়েছে।' }, 500);
        }
      }

      if (pathname === '/api/r2/presign' && request.method === 'POST') {
        try {
          const cfg = await resolveActiveR2Config(env);
          if (!cfg.configured) {
            return jsonResponse({
              success: false,
              error: `Cloudflare R2 কনফিগার করা নেই (${cfg.missing.join(', ')})। Admin Settings এ গিয়ে Key সেভ করুন।`
            }, 503);
          }
          if (!isSafeR2HttpsUrl(cfg.endpoint) || !isSafeR2HttpsUrl(cfg.publicUrl) || !isSafeR2Bucket(cfg.bucket)) {
            return jsonResponse({ success: false, error: 'Cloudflare R2 কনফিগারেশন সঠিক নয়।' }, 500);
          }

          const body = (await request.json().catch(() => ({}))) as {
            filename?: string;
            contentType?: string;
            size?: number;
          };
          const filename = typeof body.filename === 'string' ? body.filename.trim() : '';
          if (!filename) {
            return jsonResponse({ success: false, error: 'ভিডিও ফাইলের নাম আবশ্যক।' }, 400);
          }

          const dotIdx = filename.lastIndexOf('.');
          const rawExt = dotIdx >= 0 ? filename.slice(dotIdx).toLowerCase() : '';
          const safeExt = R2_ALLOWED_EXTS.has(rawExt) ? rawExt : '.mp4';

          const numericSize = Number(body.size);
          if (!Number.isFinite(numericSize) || numericSize <= 0) {
            return jsonResponse({ success: false, error: 'সঠিক ভিডিও ফাইল নির্বাচন করুন।' }, 400);
          }
          if (numericSize > R2_MAX_BYTES) {
            return jsonResponse({ success: false, error: 'ভিডিও ফাইল সর্বোচ্চ ২ GB হতে পারবে।' }, 400);
          }

          const rawMime = typeof body.contentType === 'string' ? body.contentType.trim().toLowerCase() : '';
          const fallbackMimeByExt: Record<string, string> = {
            '.mp4': 'video/mp4',
            '.m4v': 'video/mp4',
            '.webm': 'video/webm',
            '.mov': 'video/quicktime',
            '.ogg': 'video/ogg',
            '.mkv': 'video/x-matroska'
          };
          const safeMime = R2_ALLOWED_MIME.has(rawMime) ? rawMime : (fallbackMimeByExt[safeExt] || 'video/mp4');

          const randBytes = crypto.getRandomValues(new Uint8Array(6));
          const key = `Vid/${Date.now()}_${bytesToHex(randBytes)}${safeExt}`;
          const uploadUrl = await createR2PresignedUrl({
            method: 'PUT',
            endpoint: cfg.endpoint,
            bucket: cfg.bucket,
            key,
            accessKeyId: cfg.accessKeyId,
            secretAccessKey: cfg.secretAccessKey,
            contentType: safeMime,
            expiresSeconds: 900
          });

          return jsonResponse({
            success: true,
            uploadUrl,
            publicUrl: `${cfg.publicUrl}/${key}`,
            contentType: safeMime,
            key
          });
        } catch {
          return jsonResponse({ success: false, error: 'Cloudflare R2 আপলোড লিংক তৈরি করতে সমস্যা হয়েছে।' }, 500);
        }
      }
    }

    // Any other /api/* route on Cloudflare Workers returns clean JSON 404 so clients fall back to Firebase seamlessly
    return jsonResponse({ success: false, error: 'Not found' }, 404);
  }
};
