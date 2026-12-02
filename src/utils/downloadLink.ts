import { ref as rtdbRef, onValue as rtdbOnValue } from 'firebase/database';
import {
  primaryRealtimeDb,
  secondaryRealtimeDb,
  RTDB_ENDPOINTS,
  fetchRtdbJson,
  dualRtdbSet
} from '../lib/firebase';
import { useEffect, useState } from 'react';

export const DEFAULT_DOWNLOAD_LINK = 'https://ads-network.markafi189.workers.dev/';
const STORAGE_KEY = 'mk-download-direct-link';

export function getCachedDownloadLink(): string {
  if (typeof localStorage === 'undefined') return DEFAULT_DOWNLOAD_LINK;
  return localStorage.getItem(STORAGE_KEY) || DEFAULT_DOWNLOAD_LINK;
}

export async function setDownloadDirectLink(url: string): Promise<void> {
  const cleanUrl = url.trim() || DEFAULT_DOWNLOAD_LINK;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, cleanUrl);
    } catch {}
  }
  try {
    await dualRtdbSet('settings/downloadDirectLink', cleanUrl);
  } catch (err) {
    console.warn('Failed to save download link to Firebase:', err);
  }
}

export function useDownloadDirectLink() {
  const [downloadLink, setDownloadLink] = useState<string>(getCachedDownloadLink);

  useEffect(() => {
    const applyValue = (val: unknown) => {
      if (typeof val === 'string' && val.trim()) {
        const clean = val.trim();
        setDownloadLink(clean);
        try {
          localStorage.setItem(STORAGE_KEY, clean);
        } catch {}
      }
    };

    // Fast parallel REST fetch across all 3 Firebase RTDBs
    Promise.any(
      RTDB_ENDPOINTS.map(async (ep) => {
        const val = await fetchRtdbJson<string>(ep, '/settings/downloadDirectLink.json', 8000);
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
        rtdbRef(primaryRealtimeDb, 'settings/downloadDirectLink'),
        (snapshot) => applyValue(snapshot.val()),
        () => {
          try {
            unsubSecondary = rtdbOnValue(
              rtdbRef(secondaryRealtimeDb, 'settings/downloadDirectLink'),
              (snapshot) => applyValue(snapshot.val())
            );
          } catch {}
        }
      );
    } catch {}

    return () => {
      unsubPrimary();
      unsubSecondary();
    };
  }, []);

  return { downloadLink, setLink: setDownloadDirectLink };
}
