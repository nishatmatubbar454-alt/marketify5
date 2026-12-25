import { useEffect, useState } from 'react';
import { ref as rtdbRef, onValue as rtdbOnValue } from 'firebase/database';
import {
  primaryRealtimeDb,
  secondaryRealtimeDb,
  RTDB_ENDPOINTS,
  fetchRtdbJson,
  dualRtdbSet
} from '../lib/firebase';

export const DEFAULT_SITE_LOGO = '/assets/logo/header-logo.png';
export const FALLBACK_SITE_LOGO = 'https://i.ibb.co/93bcX60S/1798217611265.png';
const STORAGE_KEY = 'mk-site-logo';
const LOGO_EVENT = 'mk-site-logo-updated';

let memoryLogo = '';

export function getCachedSiteLogo(): string {
  if (memoryLogo) return memoryLogo;
  if (typeof localStorage === 'undefined') return DEFAULT_SITE_LOGO;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && saved.trim()) {
      memoryLogo = saved.trim();
      return memoryLogo;
    }
  } catch {}
  return DEFAULT_SITE_LOGO;
}

function broadcastLogo(url: string) {
  memoryLogo = url;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, url);
    } catch {}
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LOGO_EVENT, { detail: url }));
  }
}

export async function setSiteLogo(url: string): Promise<string> {
  const cleanUrl = url.trim() || DEFAULT_SITE_LOGO;
  broadcastLogo(cleanUrl);
  await dualRtdbSet('settings/siteLogo', cleanUrl);
  return cleanUrl;
}

export function useSiteLogo() {
  const [logoUrl, setLogoUrl] = useState<string>(getCachedSiteLogo);

  useEffect(() => {
    const applyValue = (val: unknown) => {
      if (typeof val === 'string' && val.trim()) {
        const clean = val.trim();
        setLogoUrl(clean);
        memoryLogo = clean;
        try {
          localStorage.setItem(STORAGE_KEY, clean);
        } catch {}
      }
    };

    const onLocalUpdate = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (typeof detail === 'string' && detail.trim()) {
        setLogoUrl(detail.trim());
      }
    };
    window.addEventListener(LOGO_EVENT, onLocalUpdate);

    // Fast parallel REST fetch across all 3 Firebase RTDBs
    Promise.any(
      RTDB_ENDPOINTS.map(async (ep) => {
        const val = await fetchRtdbJson<string>(ep, '/settings/siteLogo.json', 8000);
        if (typeof val === 'string' && val.trim()) return val.trim();
        throw new Error('empty');
      })
    )
      .then(applyValue)
      .catch(() => {});

    let unsubPrimary = () => {};
    let unsubSecondary = () => {};
    try {
      unsubPrimary = rtdbOnValue(
        rtdbRef(primaryRealtimeDb, 'settings/siteLogo'),
        (snapshot) => applyValue(snapshot.val()),
        () => {
          try {
            unsubSecondary = rtdbOnValue(
              rtdbRef(secondaryRealtimeDb, 'settings/siteLogo'),
              (snapshot) => applyValue(snapshot.val())
            );
          } catch {}
        }
      );
    } catch {}

    return () => {
      window.removeEventListener(LOGO_EVENT, onLocalUpdate);
      unsubPrimary();
      unsubSecondary();
    };
  }, []);

  return { logoUrl, setLogo: setSiteLogo };
}
