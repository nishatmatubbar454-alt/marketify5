import type { Ad } from '../types';

export interface SmartLinkState {
  status: 'idle' | 'redirecting';
  targetUrl: string;
  isExternal: boolean;
  leftAt: number;
  cooldownUntil: number;
  nextIdx: number;
  pendingReturnCooldown?: boolean;
}

export const SMARTLINK_STATE_KEY = 'mk-smartlink-nav-state';
export const SMARTLINK_INITIAL_DELAY_MS = 30 * 1000; // 30s silent grace on site entry
export const SMARTLINK_COOLDOWN_MS = 30 * 1000; // 30s silent cooldown after leaving/returning
export const SMARTLINK_LOCAL_TTL_MS = 3 * 60 * 1000;
export const SMARTLINK_DOUBLE_TAP_GUARD_MS = 900;

const PLAYER_SL_PREFIX = 'mk-player-sl-done:';
const SITE_ENTERED_AT = Date.now();

let memorySmartLinkState: SmartLinkState = {
  status: 'idle',
  targetUrl: '',
  isExternal: false,
  leftAt: 0,
  cooldownUntil: 0,
  nextIdx: 0,
  pendingReturnCooldown: false
};

export function isLikelyJsUrl(url: string): boolean {
  const lower = url.toLowerCase().split('?')[0];
  return (
    lower.endsWith('.js') ||
    lower.endsWith('.mjs') ||
    lower.includes('tag.min.js') ||
    lower.includes('invoke.js') ||
    lower.includes('brijmohan.org')
  );
}

export function isImageUrl(url: string): boolean {
  const lower = url.toLowerCase().split('?')[0].split('#')[0];
  return /\.(png|jpe?g|gif|webp|svg|avif)$/.test(lower);
}

export function extractSmartLinkUrl(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('<')) return undefined;
  if (/^(https?:)?\/\/[^\s<>"']+$/i.test(trimmed)) {
    const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
    if (!isLikelyJsUrl(normalized) && !isImageUrl(normalized)) {
      return normalized;
    }
  }
  return undefined;
}

export function extractActiveSmartLinks(ads: Ad[]): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  ads.forEach((ad) => {
    if (ad.status !== 'on' || !ad.script?.trim()) return;
    if (ad.type !== 'smart_link') return;
    const url = extractSmartLinkUrl(ad.script);
    if (url && !seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
  });
  return urls;
}

function parseSmartLinkState(raw: string | null): SmartLinkState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SmartLinkState>;
    return {
      status: parsed.status === 'redirecting' ? 'redirecting' : 'idle',
      targetUrl: typeof parsed.targetUrl === 'string' ? parsed.targetUrl : '',
      isExternal: Boolean(parsed.isExternal),
      leftAt: typeof parsed.leftAt === 'number' ? parsed.leftAt : 0,
      cooldownUntil: typeof parsed.cooldownUntil === 'number' ? parsed.cooldownUntil : 0,
      nextIdx: typeof parsed.nextIdx === 'number' ? parsed.nextIdx : 0,
      pendingReturnCooldown: Boolean(parsed.pendingReturnCooldown)
    };
  } catch {
    return null;
  }
}

export function readSmartLinkState(): { state: SmartLinkState; fromLocalFallback: boolean } {
  try {
    const sess = parseSmartLinkState(sessionStorage.getItem(SMARTLINK_STATE_KEY));
    if (sess) {
      memorySmartLinkState = sess;
      return { state: sess, fromLocalFallback: false };
    }
    const loc = parseSmartLinkState(localStorage.getItem(SMARTLINK_STATE_KEY));
    if (loc) {
      memorySmartLinkState = loc;
      return { state: loc, fromLocalFallback: true };
    }
  } catch {}
  return { state: memorySmartLinkState, fromLocalFallback: false };
}

export function writeSmartLinkState(next: SmartLinkState) {
  memorySmartLinkState = next;
  try {
    const serialized = JSON.stringify(next);
    sessionStorage.setItem(SMARTLINK_STATE_KEY, serialized);
    localStorage.setItem(SMARTLINK_STATE_KEY, serialized);
  } catch {}
}

function isAndroidWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (!/Android/i.test(ua)) return false;
  return /; wv\)|\bWebView\b|FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|\bwv\b/i.test(ua);
}

function buildAndroidChromeIntentUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const scheme = parsed.protocol.replace(':', '');
    const target = parsed.host + parsed.pathname + parsed.search + parsed.hash;
    return `intent://${target}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(parsed.href)};end`;
  } catch {
    return null;
  }
}

/**
 * Opens a Smart Link in a brand-new separate browser tab (or launches Google Chrome
 * externally when running inside an Android APK WebView / in-app browser).
 * NEVER navigates or replaces the current website tab.
 */
export function openSmartLinkInNewTab(smartUrl: string): boolean {
  if (!smartUrl || typeof document === 'undefined') return false;

  let targetHref = smartUrl;
  if (isAndroidWebView()) {
    const intentUrl = buildAndroidChromeIntentUrl(smartUrl);
    if (intentUrl) {
      targetHref = intentUrl;
    }
  }

  try {
    const anchor = document.createElement('a');
    anchor.href = targetHref;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer external';
    anchor.setAttribute('data-no-smartlink', 'true');
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    window.setTimeout(() => {
      try {
        anchor.remove();
      } catch {}
    }, 150);
    return true;
  } catch {
    return false;
  }
}

export function isWithinInitialGracePeriod(now = Date.now()): boolean {
  return now - SITE_ENTERED_AT < SMARTLINK_INITIAL_DELAY_MS;
}

export function isSmartLinkAllowedNow(now = Date.now()): boolean {
  if (isWithinInitialGracePeriod(now)) {
    return false;
  }
  const { state } = readSmartLinkState();
  if (now - state.leftAt < SMARTLINK_DOUBLE_TAP_GUARD_MS) {
    return false;
  }
  if (state.cooldownUntil > now) {
    return false;
  }
  return true;
}

export function recordSmartLinkReturn(now = Date.now()) {
  const { state } = readSmartLinkState();
  if (!state.pendingReturnCooldown) return;
  if (state.leftAt > 0 && now - state.leftAt < SMARTLINK_DOUBLE_TAP_GUARD_MS) return;

  writeSmartLinkState({
    ...state,
    status: 'idle',
    targetUrl: '',
    isExternal: false,
    pendingReturnCooldown: false,
    cooldownUntil: Math.max(state.cooldownUntil, now + SMARTLINK_COOLDOWN_MS)
  });
}

export function triggerSmartLinkRedirect(
  links: string[],
  _targetUrl: string = '',
  _isExternal: boolean = false
): boolean {
  if (!links.length) return false;
  const now = Date.now();
  if (!isSmartLinkAllowedNow(now)) return false;

  const { state } = readSmartLinkState();
  const idx = Math.abs(state.nextIdx) % links.length;
  const smartUrl = links[idx];
  if (!smartUrl) return false;

  writeSmartLinkState({
    status: 'idle',
    targetUrl: '',
    isExternal: false,
    leftAt: now,
    cooldownUntil: now + SMARTLINK_COOLDOWN_MS,
    nextIdx: (idx + 1) % links.length,
    pendingReturnCooldown: true
  });

  return openSmartLinkInNewTab(smartUrl);
}

export function isPlayerSmartLinkDone(playerKey: string): boolean {
  if (!playerKey) return true;
  const storageKey = `${PLAYER_SL_PREFIX}${playerKey}`;
  try {
    if (localStorage.getItem(storageKey) === '1') return true;
    if (sessionStorage.getItem(storageKey) === '1') return true;
  } catch {}
  return false;
}

export function markPlayerSmartLinkDone(playerKey: string) {
  if (!playerKey) return;
  const storageKey = `${PLAYER_SL_PREFIX}${playerKey}`;
  try {
    localStorage.setItem(storageKey, '1');
    sessionStorage.setItem(storageKey, '1');
  } catch {}
}
