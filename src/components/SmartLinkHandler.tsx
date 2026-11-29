import { useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAds } from '../hooks/useAds';
import {
  SMARTLINK_COOLDOWN_MS,
  SMARTLINK_DOUBLE_TAP_GUARD_MS,
  SMARTLINK_LOCAL_TTL_MS,
  extractActiveSmartLinks,
  readSmartLinkState,
  triggerSmartLinkRedirect,
  writeSmartLinkState
} from '../utils/smartLink';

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

/**
 * Independent Smart Link Redirect Engine.
 * Completely decoupled from SocialBarAds: uses ONLY `smart_link` ads (`status === 'on'`).
 * - Silent 30s background cooldown across public pages
 * - Automatically resumes intended navigation on browser Back
 * - Strictly disabled on Admin Panel routes (/erfan*, /admin*) and `[data-no-smartlink="true"]` areas
 */
export function SmartLinkHandler() {
  const { smartLinks } = useAds();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const isAdminRoute = pathname.startsWith('/erfan') || pathname.startsWith('/admin');

  const activeSmartLinks = useMemo(() => {
    if (isAdminRoute) return [] as string[];
    return extractActiveSmartLinks(smartLinks);
  }, [smartLinks, isAdminRoute]);

  const smartLinksRef = useRef<string[]>([]);
  smartLinksRef.current = activeSmartLinks;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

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

      // Never intercept clicks on floating Social Bar / external ad widgets rendered outside #root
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
