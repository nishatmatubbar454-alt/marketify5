import { useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAds } from '../hooks/useAds';
import {
  SMARTLINK_COOLDOWN_MS,
  SMARTLINK_DOUBLE_TAP_GUARD_MS,
  SMARTLINK_LOCAL_TTL_MS,
  extractActiveSmartLinks,
  extractSmartLinkUrl,
  isImageUrl,
  isLikelyJsUrl,
  readSmartLinkState,
  triggerSmartLinkRedirect,
  writeSmartLinkState
} from '../utils/smartLink';

interface ParsedScriptNode {
  attrs: Record<string, string>;
  code?: string;
}

interface ParsedAdSnippet {
  scripts: ParsedScriptNode[];
  htmlNodesMarkup: string;
  smartLinkUrl?: string;
}

function hashString(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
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
    const smartUrl = extractSmartLinkUrl(trimmed);
    if (smartUrl) {
      return {
        scripts: [],
        htmlNodesMarkup: '',
        smartLinkUrl: smartUrl
      };
    }
    if (isImageUrl(normalizedUrl)) {
      return { scripts: [], htmlNodesMarkup: '' };
    }
    return { scripts: [], htmlNodesMarkup: '' };
  }

  // Case 3: Raw inline JavaScript (without <script> tags)
  return {
    scripts: [{ attrs: { type: 'text/javascript' }, code: trimmed }],
    htmlNodesMarkup: ''
  };
}

function resolveNavigationTarget(target: HTMLElement): { url: string; isExternal: boolean } | null {
  const customEl = target.closest('[data-smartlink-target]') as HTMLElement | null;
  if (customEl) {
    const customUrl = (customEl.getAttribute('data-smartlink-target') || '').trim();
    if (customUrl && !customUrl.startsWith('/erfan') && !customUrl.startsWith('/admin')) {
      return { url: customUrl, isExternal: false };
    }
  }

  const anchor = target.closest('a[href]') as HTMLAnchorElement | null;
  if (!anchor) return null;

  const rawHref = (anchor.getAttribute('href') || '').trim();
  if (
    !rawHref ||
    rawHref.startsWith('#') ||
    rawHref.startsWith('javascript:') ||
    rawHref.startsWith('mailto:') ||
    rawHref.startsWith('tel:')
  ) {
    return null;
  }

  try {
    const parsed = new URL(anchor.href, window.location.origin);
    if (parsed.origin === window.location.origin) {
      if (parsed.pathname.startsWith('/erfan') || parsed.pathname.startsWith('/admin')) {
        return null;
      }
      return { url: parsed.pathname + parsed.search + parsed.hash, isExternal: false };
    }
    return { url: parsed.href, isExternal: true };
  } catch {
    return null;
  }
}

export function SocialBarAds() {
  const { ads, socialBars } = useAds();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const isHomeRoute = pathname === '/' || pathname === '/index.html';
  const isAdminRoute = pathname.startsWith('/erfan') || pathname.startsWith('/admin');
  // Floating/script SocialBarAds are blocked on Homepage ('/') and Admin Panel; active on all other public pages
  const isPopupBlockedRoute = isHomeRoute || isAdminRoute;

  const activeSocialBars = useMemo(() => {
    return socialBars.filter((ad) => ad.status === 'on' && Boolean(ad.script?.trim()));
  }, [socialBars]);

  const activeSmartLinks = useMemo(() => {
    if (isAdminRoute) return [] as string[];
    return extractActiveSmartLinks(ads);
  }, [ads, isAdminRoute]);

  const signature = useMemo(() => {
    if (isPopupBlockedRoute) return 'blocked';
    return activeSocialBars
      .map((a) => `${a.id}:${hashString(a.script || '')}`)
      .join('||');
  }, [isPopupBlockedRoute, activeSocialBars]);

  const injectedNodesRef = useRef<Map<string, HTMLElement[]>>(new Map());
  const activeSocialBarsRef = useRef(activeSocialBars);
  activeSocialBarsRef.current = activeSocialBars;
  const smartLinksRef = useRef<string[]>([]);
  smartLinksRef.current = activeSmartLinks;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  // 1. Floating Social Bar / Script Ads (Blocked on '/' and Admin routes)
  useEffect(() => {
    const HOST_ID = 'mk-global-ad-host';
    const BLOCK_STYLE_ID = 'mk-block-socialbar-overlay';
    const bars = activeSocialBarsRef.current;

    if (!isPopupBlockedRoute) {
      document.getElementById(BLOCK_STYLE_ID)?.remove();
    }

    if (isPopupBlockedRoute || bars.length === 0) {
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
    const seenScriptSrcs = new Set<string>();
    const seenInlineCodes = new Set<string>();

    let htmlHost = document.getElementById(HOST_ID);
    if (!htmlHost) {
      htmlHost = document.createElement('div');
      htmlHost.id = HOST_ID;
      htmlHost.style.display = 'contents';
      document.body.appendChild(htmlHost);
    }

    bars.forEach((ad) => {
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
        const rawSrc = scriptNode.attrs.src || scriptNode.attrs.SRC || '';
        const normalizedSrc = rawSrc ? (rawSrc.startsWith('//') ? `https:${rawSrc}` : rawSrc) : '';

        // Prevent duplicate injection of the exact same ad zone script or inline snippet
        if (normalizedSrc) {
          if (seenScriptSrcs.has(normalizedSrc)) return;
          seenScriptSrcs.add(normalizedSrc);
        } else if (scriptNode.code) {
          const codeHash = hashString(scriptNode.code);
          if (seenInlineCodes.has(codeHash)) return;
          seenInlineCodes.add(codeHash);
        }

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
        // Apply non-src attributes (such as data-zone, data-cfasync, async) before src
        Object.entries(scriptNode.attrs).forEach(([attrName, attrVal]) => {
          if (attrName.toLowerCase() !== 'src') {
            scriptEl.setAttribute(attrName, attrVal);
          }
        });

        if (!scriptEl.type) {
          scriptEl.type = 'text/javascript';
        }
        scriptEl.dataset.socialbarKey = uniqueKey;
        scriptEl.dataset.adId = ad.id;

        if (normalizedSrc) {
          scriptEl.setAttribute('src', normalizedSrc);
        }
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
  }, [signature, isPopupBlockedRoute]);

  // 2. Smart Link Redirect (30s silent cooldown; skips video player container & admin routes; auto-returns on Back)
  useEffect(() => {
    if (isAdminRoute) return;

    const completePendingTargetOnReturn = (minAgeMs: number) => {
      const currentPath = window.location.pathname || '';
      if (currentPath.startsWith('/erfan') || currentPath.startsWith('/admin')) return;

      const { state, fromLocalFallback } = readSmartLinkState();
      if (state.status !== 'redirecting') return;

      const elapsed = Date.now() - state.leftAt;
      if (elapsed < minAgeMs) return;

      if (fromLocalFallback && elapsed > SMARTLINK_LOCAL_TTL_MS) {
        writeSmartLinkState({
          status: 'idle',
          targetUrl: '',
          isExternal: false,
          leftAt: 0,
          cooldownUntil: state.cooldownUntil,
          nextIdx: state.nextIdx
        });
        return;
      }

      const targetUrl = state.targetUrl;
      const isExternal = state.isExternal;

      // Clear pending state & start 30-second silent cooldown from return moment
      writeSmartLinkState({
        status: 'idle',
        targetUrl: '',
        isExternal: false,
        leftAt: 0,
        cooldownUntil: Date.now() + SMARTLINK_COOLDOWN_MS,
        nextIdx: state.nextIdx
      });

      if (!targetUrl) return;
      const currentUrl = window.location.pathname + window.location.search + window.location.hash;
      if (!isExternal && targetUrl === currentUrl) return;

      if (isExternal) {
        try {
          window.location.assign(targetUrl);
        } catch {
          window.location.href = targetUrl;
        }
      } else {
        navigateRef.current(targetUrl);
      }
    };

    completePendingTargetOnReturn(0);

    const onPageShow = () => completePendingTargetOnReturn(0);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        completePendingTargetOnReturn(350);
      }
    };
    const onFocus = () => completePendingTargetOnReturn(350);

    const handleSmartLinkClickCapture = (e: MouseEvent) => {
      const currentPath = window.location.pathname || '';
      if (currentPath.startsWith('/erfan') || currentPath.startsWith('/admin')) return;
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      const links = smartLinksRef.current;
      if (!links.length) return;

      const target = e.target as HTMLElement | null;
      if (!target) return;

      // Allow floating Social Bar / external ad widgets rendered outside #root to handle their own clicks
      if (!target.closest('#root') || target.closest('#mk-global-ad-host')) {
        return;
      }

      if (target.closest('[data-no-smartlink="true"], input, textarea, select, option')) {
        return;
      }

      // Never hijack direct Admin Panel link access
      const anchorEl = target.closest('a[href]') as HTMLAnchorElement | null;
      if (anchorEl) {
        try {
          const parsedHref = new URL(anchorEl.href, window.location.origin);
          if (
            parsedHref.origin === window.location.origin &&
            (parsedHref.pathname.startsWith('/erfan') || parsedHref.pathname.startsWith('/admin'))
          ) {
            return;
          }
        } catch {}
      }

      const resolved = resolveNavigationTarget(target);
      const currentUrl = window.location.pathname + window.location.search + window.location.hash;
      const hasDistinctNavTarget = Boolean(resolved && (resolved.isExternal || resolved.url !== currentUrl));

      const now = Date.now();
      const { state } = readSmartLinkState();

      if (state.status === 'redirecting') {
        if (now - state.leftAt < SMARTLINK_DOUBLE_TAP_GUARD_MS) {
          e.preventDefault();
          return;
        }
        writeSmartLinkState({
          status: 'idle',
          targetUrl: '',
          isExternal: false,
          leftAt: 0,
          cooldownUntil: now + SMARTLINK_COOLDOWN_MS,
          nextIdx: state.nextIdx
        });
        return;
      }

      if (state.cooldownUntil > now) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') {
        e.stopImmediatePropagation();
      }

      triggerSmartLinkRedirect(
        links,
        hasDistinctNavTarget && resolved ? resolved.url : '',
        hasDistinctNavTarget && resolved ? resolved.isExternal : false
      );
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
  }, [isAdminRoute]);

  return null;
}
