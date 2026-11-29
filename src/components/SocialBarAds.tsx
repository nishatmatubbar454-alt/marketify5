import { useEffect, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAds } from '../hooks/useAds';

interface ParsedScriptNode {
  attrs: Record<string, string>;
  code?: string;
}

interface ParsedAdSnippet {
  scripts: ParsedScriptNode[];
  htmlNodesMarkup: string;
  smartLinkUrl?: string;
}

interface SmartLinkState {
  status: 'idle' | 'redirecting' | 'returned';
  leftAt: number;
  allowUntil: number;
  nextIdx: number;
}

const SMARTLINK_STATE_KEY = 'mk-smartlink-state';
const SMARTLINK_ALLOW_WINDOW_MS = 35000;
const SMARTLINK_DOUBLE_TAP_GUARD_MS = 1000;

let memorySmartLinkState: SmartLinkState = {
  status: 'idle',
  leftAt: 0,
  allowUntil: 0,
  nextIdx: 0
};

function readSmartLinkState(): SmartLinkState {
  try {
    const raw = localStorage.getItem(SMARTLINK_STATE_KEY) || sessionStorage.getItem(SMARTLINK_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SmartLinkState>;
      const state: SmartLinkState = {
        status: parsed.status === 'redirecting' || parsed.status === 'returned' ? parsed.status : 'idle',
        leftAt: typeof parsed.leftAt === 'number' ? parsed.leftAt : 0,
        allowUntil: typeof parsed.allowUntil === 'number' ? parsed.allowUntil : 0,
        nextIdx: typeof parsed.nextIdx === 'number' ? parsed.nextIdx : 0
      };
      memorySmartLinkState = state;
      return state;
    }
  } catch {}
  return memorySmartLinkState;
}

function writeSmartLinkState(next: SmartLinkState) {
  memorySmartLinkState = next;
  try {
    const serialized = JSON.stringify(next);
    localStorage.setItem(SMARTLINK_STATE_KEY, serialized);
    sessionStorage.setItem(SMARTLINK_STATE_KEY, serialized);
  } catch {}
}

function hashString(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

function isLikelyJsUrl(url: string): boolean {
  const lower = url.toLowerCase().split('?')[0];
  return (
    lower.endsWith('.js') ||
    lower.endsWith('.mjs') ||
    lower.includes('tag.min.js') ||
    lower.includes('invoke.js') ||
    lower.includes('brijmohan.org')
  );
}

function isImageUrl(url: string): boolean {
  const lower = url.toLowerCase().split('?')[0].split('#')[0];
  return /\.(png|jpe?g|gif|webp|svg|avif)$/.test(lower);
}

function parseAdSnippet(raw: string): ParsedAdSnippet {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { scripts: [], htmlNodesMarkup: '' };
  }

  // Case 1: Contains HTML / <script> / <ins> / <div> / <a> / <iframe>
  if (trimmed.includes('<')) {
    const scripts: ParsedScriptNode[] = [];
    const wrapper = document.createElement('div');
    wrapper.innerHTML = trimmed;

    const scriptTags = Array.from(wrapper.querySelectorAll('script'));
    scriptTags.forEach((s) => {
      const attrs: Record<string, string> = {};
      Array.from(s.attributes).forEach((attr) => {
        attrs[attr.name] = attr.value;
      });
      const code = (s.textContent || '').trim();
      if (attrs.src || code) {
        scripts.push({ attrs, code: code || undefined });
      }
      s.remove();
    });

    const htmlNodesMarkup = wrapper.innerHTML.trim();
    return { scripts, htmlNodesMarkup };
  }

  // Case 2: Bare URL (either a JS tag URL or a Smart Link / Direct Link URL)
  if (/^(https?:)?\/\/[^\s<>"']+$/i.test(trimmed)) {
    const normalizedUrl = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
    if (isLikelyJsUrl(normalizedUrl)) {
      return {
        scripts: [{ attrs: { src: normalizedUrl, async: 'true', 'data-cfasync': 'false' } }],
        htmlNodesMarkup: ''
      };
    }
    if (!isImageUrl(normalizedUrl)) {
      // Bare Smart Link / Direct Link URL (e.g. https://arwf.org/4/..., https://directyp.org/4/...)
      return {
        scripts: [],
        htmlNodesMarkup: '',
        smartLinkUrl: normalizedUrl
      };
    }
    return { scripts: [], htmlNodesMarkup: '' };
  }

  // Case 3: Raw inline JavaScript (without <script> tags)
  return {
    scripts: [{ attrs: { type: 'text/javascript' }, code: trimmed }],
    htmlNodesMarkup: ''
  };
}

export function SocialBarAds() {
  const { ads, socialBars } = useAds();
  const { pathname } = useLocation();
  const isHomeRoute = pathname === '/' || pathname === '/index.html';
  const isAdminRoute = pathname.startsWith('/erfan') || pathname.startsWith('/admin');
  // Floating/script SocialBarAds are blocked on Homepage ('/') and Admin Panel; active on all other public pages
  const isPopupBlockedRoute = isHomeRoute || isAdminRoute;

  const activeSocialBars = useMemo(() => {
    return socialBars.filter((ad) => ad.status === 'on' && Boolean(ad.script?.trim()));
  }, [socialBars]);

  // Extract all active Smart Link / Direct Link URLs across active social_bar/in_feed ads
  // (Smart Links don't render any popup/overlay UI, so they work cleanly across ALL public pages including '/', and NEVER in Admin)
  const activeSmartLinks = useMemo(() => {
    if (isAdminRoute) return [] as string[];
    const urls: string[] = [];
    const seen = new Set<string>();
    ads.forEach((ad) => {
      if (ad.status !== 'on' || !ad.script?.trim()) return;
      if (ad.type !== 'social_bar') return;
      const parsed = parseAdSnippet(ad.script);
      if (parsed.smartLinkUrl && !seen.has(parsed.smartLinkUrl)) {
        seen.add(parsed.smartLinkUrl);
        urls.push(parsed.smartLinkUrl);
      }
    });
    return urls;
  }, [ads, isAdminRoute]);

  const signature = useMemo(() => {
    if (isPopupBlockedRoute) return 'blocked';
    return activeSocialBars
      .map((a) => `${a.id}:${hashString(a.script || '')}`)
      .join('||');
  }, [isPopupBlockedRoute, activeSocialBars]);

  const injectedNodesRef = useRef<Map<string, HTMLElement[]>>(new Map());
  const smartLinksRef = useRef<string[]>([]);
  smartLinksRef.current = activeSmartLinks;

  // 1. Floating Social Bar / Script Ads (Blocked on '/' and Admin routes)
  useEffect(() => {
    const HOST_ID = 'mk-global-ad-host';
    const BLOCK_STYLE_ID = 'mk-block-socialbar-overlay';

    if (!isPopupBlockedRoute) {
      document.getElementById(BLOCK_STYLE_ID)?.remove();
    }

    if (isPopupBlockedRoute || activeSocialBars.length === 0) {
      injectedNodesRef.current.forEach((nodes) => {
        nodes.forEach((el) => el.remove());
      });
      injectedNodesRef.current.clear();
      const host = document.getElementById(HOST_ID);
      if (host) host.remove();

      if (isPopupBlockedRoute && !document.getElementById(BLOCK_STYLE_ID)) {
        const styleEl = document.createElement('style');
        styleEl.id = BLOCK_STYLE_ID;
        styleEl.textContent =
          'body > *:not(#root):not(script):not(style):not(link) { display: none !important; visibility: hidden !important; pointer-events: none !important; }';
        document.head.appendChild(styleEl);
      }
      return;
    }

    const desiredKeys = new Set<string>();

    let htmlHost = document.getElementById(HOST_ID);
    if (!htmlHost) {
      htmlHost = document.createElement('div');
      htmlHost.id = HOST_ID;
      htmlHost.style.display = 'contents';
      document.body.appendChild(htmlHost);
    }

    activeSocialBars.forEach((ad) => {
      const parsed = parseAdSnippet(ad.script);
      const adHash = hashString(ad.script);

      if (parsed.htmlNodesMarkup) {
        const htmlKey = `sb-html-${ad.id}-${adHash}`;
        desiredKeys.add(htmlKey);
        if (!injectedNodesRef.current.has(htmlKey)) {
          const box = document.createElement('div');
          box.dataset.socialbarKey = htmlKey;
          box.dataset.adId = ad.id;
          box.innerHTML = parsed.htmlNodesMarkup;
          htmlHost!.appendChild(box);
          injectedNodesRef.current.set(htmlKey, [box]);
        }
      }

      parsed.scripts.forEach((scriptNode, index) => {
        const uniqueKey = `sb-js-${ad.id}-${index}-${adHash}`;
        desiredKeys.add(uniqueKey);

        if (injectedNodesRef.current.has(uniqueKey)) {
          return;
        }
        const existingInDom = document.querySelector(`[data-socialbar-key="${uniqueKey}"]`) as HTMLElement | null;
        if (existingInDom) {
          injectedNodesRef.current.set(uniqueKey, [existingInDom]);
          return;
        }

        const scriptEl = document.createElement('script');
        Object.entries(scriptNode.attrs).forEach(([attrName, attrVal]) => {
          if (attrName.toLowerCase() === 'src') {
            const normalizedSrc = attrVal.startsWith('//') ? `https:${attrVal}` : attrVal;
            scriptEl.setAttribute('src', normalizedSrc);
          } else {
            scriptEl.setAttribute(attrName, attrVal);
          }
        });

        if (!scriptEl.type) {
          scriptEl.type = 'text/javascript';
        }
        scriptEl.dataset.socialbarKey = uniqueKey;
        scriptEl.dataset.adId = ad.id;

        if (scriptNode.code) {
          scriptEl.text = scriptNode.code;
        }

        scriptEl.onerror = () => {
          // Suppress third-party ad network load errors silently
        };

        try {
          (document.body || document.head).appendChild(scriptEl);
          injectedNodesRef.current.set(uniqueKey, [scriptEl]);
        } catch {
          // Fail gracefully
        }
      });
    });

    for (const [key, nodes] of injectedNodesRef.current.entries()) {
      if (!desiredKeys.has(key)) {
        nodes.forEach((el) => el.remove());
        injectedNodesRef.current.delete(key);
      }
    }
  }, [signature, isPopupBlockedRoute, activeSocialBars]);

  // 2. Smart Link Redirect + Back-Works-Normally Engine (Active on ALL public pages, NEVER in Admin Panel)
  useEffect(() => {
    if (isAdminRoute || activeSmartLinks.length === 0) return;

    const markReturnedIfComingBack = () => {
      const state = readSmartLinkState();
      if (state.status === 'redirecting' && Date.now() - state.leftAt > 400) {
        writeSmartLinkState({
          status: 'returned',
          leftAt: state.leftAt,
          allowUntil: Date.now() + SMARTLINK_ALLOW_WINDOW_MS,
          nextIdx: state.nextIdx
        });
      }
    };

    // Detect return via fresh reload, BFCache pageshow, tab focus, or visibility change
    markReturnedIfComingBack();
    const onPageShow = () => markReturnedIfComingBack();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        markReturnedIfComingBack();
      }
    };
    const onFocus = () => markReturnedIfComingBack();

    const handleSmartLinkClickCapture = (e: MouseEvent) => {
      const currentPath = window.location.pathname || '';
      if (currentPath.startsWith('/erfan') || currentPath.startsWith('/admin')) return;
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      const links = smartLinksRef.current;
      if (!links.length) return;

      const target = e.target as HTMLElement | null;
      if (!target) return;

      // Never hijack form inputs, lock screen keypad, or explicitly excluded elements
      if (target.closest('[data-no-smartlink="true"], input, textarea, select, option')) {
        return;
      }

      // Only trigger when user clicks a button, link, or interactive card
      const interactiveEl = target.closest('a, button, [role="button"], article');
      if (!interactiveEl) return;

      const now = Date.now();
      const state = readSmartLinkState();

      // If browser just came back without firing pageshow/visibilitychange first, unlock immediately
      if (state.status === 'redirecting') {
        if (now - state.leftAt < SMARTLINK_DOUBLE_TAP_GUARD_MS) {
          e.preventDefault();
          return;
        }
        writeSmartLinkState({
          status: 'returned',
          leftAt: state.leftAt,
          allowUntil: now + SMARTLINK_ALLOW_WINDOW_MS,
          nextIdx: state.nextIdx
        });
        return;
      }

      // Inside grace period after pressing Back: let clicked button/link execute normally!
      if (state.status === 'returned' && now < state.allowUntil) {
        return;
      }

      // Ready to trigger Smart Link redirect on this click!
      const idx = Math.abs(state.nextIdx) % links.length;
      const smartUrl = links[idx];
      if (!smartUrl) return;

      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') {
        e.stopImmediatePropagation();
      }

      writeSmartLinkState({
        status: 'redirecting',
        leftAt: now,
        allowUntil: 0,
        nextIdx: (idx + 1) % links.length
      });

      try {
        window.location.assign(smartUrl);
      } catch {
        window.location.href = smartUrl;
      }
    };

    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    document.addEventListener('click', handleSmartLinkClickCapture, { capture: true });

    return () => {
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('click', handleSmartLinkClickCapture, { capture: true });
    };
  }, [isAdminRoute, activeSmartLinks]);

  return null;
}
