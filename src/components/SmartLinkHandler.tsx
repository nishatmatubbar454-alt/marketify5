import { useEffect, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAds } from '../hooks/useAds';
import {
  SMARTLINK_DOUBLE_TAP_GUARD_MS,
  extractActiveSmartLinks,
  readSmartLinkState,
  triggerSmartLinkRedirect,
  writeSmartLinkState
} from '../utils/smartLink';

function isExternalAnchorClick(target: HTMLElement): boolean {
  const anchor = target.closest('a[href]') as HTMLAnchorElement | null;
  if (!anchor) return false;

  const rawHref = (anchor.getAttribute('href') || '').trim();
  if (
    !rawHref ||
    rawHref.startsWith('#') ||
    rawHref.startsWith('javascript:') ||
    rawHref.startsWith('mailto:') ||
    rawHref.startsWith('tel:')
  ) {
    return false;
  }

  try {
    const parsed = new URL(anchor.href, window.location.origin);
    return parsed.origin !== window.location.origin;
  } catch {
    return false;
  }
}

/**
 * Independent Smart Link Engine (Separate Chrome / New Tab).
 * Completely decoupled from SocialBarAds: uses ONLY `smart_link` ads (`status === 'on'`).
 * - Always opens Smart Links in a separate new tab (or external Chrome browser on Android WebView)
 * - NEVER replaces or loads the ad inside our website's tab
 * - Silent 30s background cooldown across public pages
 * - Strictly disabled on Admin Panel routes (/erfan*, /admin*) and `[data-no-smartlink="true"]` areas
 */
export function SmartLinkHandler() {
  const { smartLinks } = useAds();
  const { pathname } = useLocation();

  const isAdminRoute = pathname.startsWith('/erfan') || pathname.startsWith('/admin');

  const activeSmartLinks = useMemo(() => {
    if (isAdminRoute) return [] as string[];
    return extractActiveSmartLinks(smartLinks);
  }, [smartLinks, isAdminRoute]);

  const smartLinksRef = useRef<string[]>([]);
  smartLinksRef.current = activeSmartLinks;

  useEffect(() => {
    if (isAdminRoute) return;

    // Clear any stale same-tab redirecting state from previous versions
    const { state: initialState } = readSmartLinkState();
    if (initialState.status === 'redirecting') {
      writeSmartLinkState({
        status: 'idle',
        targetUrl: '',
        isExternal: false,
        leftAt: initialState.leftAt,
        cooldownUntil: initialState.cooldownUntil,
        nextIdx: initialState.nextIdx
      });
    }

    const handleSmartLinkClickCapture = (e: MouseEvent) => {
      const currentPath = window.location.pathname || '';
      if (currentPath.startsWith('/erfan') || currentPath.startsWith('/admin')) return;
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      const links = smartLinksRef.current;
      if (!links.length) return;

      const target = e.target as HTMLElement | null;
      if (!target) return;

      // Never intercept synthetic anchors or floating Social Bar / external ad widgets rendered outside #root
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

      const now = Date.now();
      const { state } = readSmartLinkState();

      if (now - state.leftAt < SMARTLINK_DOUBLE_TAP_GUARD_MS) {
        return;
      }

      if (state.cooldownUntil > now) {
        return;
      }

      // Avoid opening two external tabs at the exact same click
      if (isExternalAnchorClick(target)) {
        e.preventDefault();
        e.stopPropagation();
      }

      // Open Smart Link in a separate new tab / Chrome browser while keeping our website intact
      triggerSmartLinkRedirect(links);
    };

    document.addEventListener('click', handleSmartLinkClickCapture, { capture: true });

    return () => {
      document.removeEventListener('click', handleSmartLinkClickCapture, { capture: true });
    };
  }, [isAdminRoute]);

  return null;
}
