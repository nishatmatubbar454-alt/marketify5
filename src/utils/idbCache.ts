/**
 * Storage-Zero Cache Policy:
 * We intentionally do NOT write video catalogs into browser IndexedDB or localStorage
 * so device storage stays near 0 KB and browsers never hoard stale 20MB dumps.
 * Any previous offline database ('marketify_offline_v2') is automatically purged.
 */

import type { Video } from '../types';

const LEGACY_DB_NAME = 'marketify_offline_v2';
let purgeAttempted = false;

export function purgeLegacyVideoStorage(): void {
  if (purgeAttempted || typeof window === 'undefined') return;
  purgeAttempted = true;
  try {
    window.localStorage?.removeItem('mk-local-videos');
  } catch {}
  try {
    if (window.indexedDB) {
      window.indexedDB.deleteDatabase(LEGACY_DB_NAME);
    }
  } catch {}
}

export async function getIdbVideos(): Promise<Video[] | null> {
  purgeLegacyVideoStorage();
  return null;
}

export async function setIdbVideos(_videos: Video[]): Promise<void> {
  purgeLegacyVideoStorage();
}
