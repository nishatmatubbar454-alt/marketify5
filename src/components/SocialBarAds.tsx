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
}

function hashString(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

function parseSocialBarSnippet(raw: string): ParsedAdSnippet {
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

  // Case 2: Bare script URL (e.g., https://.../tag.min.js or //...)
  if (/^(https?:)?\/\/[^\s<>"']+$/i.test(trimmed)) {
    const normalizedUrl = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
    return {
      scripts: [{ attrs: { src: normalizedUrl, async: 'true', 'data-cfasync': 'false' } }],
      htmlNodesMarkup: ''
    };
  }

  // Case 3: Raw inline JavaScript (without <script> tags)
  return {
    scripts: [{ attrs: { type: 'text/javascript' }, code: trimmed }],
    htmlNodesMarkup: ''
  };
}

/**
 * Independent Social Bar / Popunder / Push Script Engine.
 * Completely decoupled from SmartLinkHandler: handles ONLY `social_bar` ads (`status === 'on'`).
 * - Blocked on Homepage ('/') and Admin Panel (/erfan*, /admin*)
 * - Active on /video/:id, /trending, /history, /favorites
 */
export function SocialBarAds() {
  const { socialBars } = useAds();
  const { pathname } = useLocation();

  const isHomeRoute = pathname === '/' || pathname === '/index.html';
  const isAdminRoute = pathname.startsWith('/erfan') || pathname.startsWith('/admin');
  // Floating/script SocialBarAds are blocked on Homepage ('/') and Admin Panel; active on all other public pages
  const isPopupBlockedRoute = isHomeRoute || isAdminRoute;

  const activeSocialBars = useMemo(() => {
    return socialBars.filter((ad) => ad.status === 'on' && Boolean(ad.script?.trim()));
  }, [socialBars]);

  const signature = useMemo(() => {
    if (isPopupBlockedRoute) return 'blocked';
    return activeSocialBars
      .map((a) => `${a.id}:${hashString(a.script || '')}`)
      .join('||');
  }, [isPopupBlockedRoute, activeSocialBars]);

  const injectedNodesRef = useRef<Map<string, HTMLElement[]>>(new Map());
  const activeSocialBarsRef = useRef(activeSocialBars);
  activeSocialBarsRef.current = activeSocialBars;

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
      const parsed = parseSocialBarSnippet(ad.script);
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

  return null;
}
