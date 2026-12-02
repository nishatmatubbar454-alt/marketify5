import React from 'react';
import { Header } from '../components/Header';
import { BannerAd } from '../components/BannerAd';
import { VideoCard } from '../components/VideoCard';
import { useVideos } from '../hooks/useVideos';
import { getHistory } from '../utils/helpers';
import { ClockIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { fetchVideoByIdAcrossFirebases } from '../lib/firebase';
import type { Video } from '../types';

const MAX_HISTORY_VIDEOS = 5;

export function HistoryPage() {
  const { videos, loading } = useVideos();
  const [historyIds, setHistoryIds] = React.useState<string[]>(() => getHistory().slice(0, MAX_HISTORY_VIDEOS));
  const [resolvedMap, setResolvedMap] = React.useState<Record<string, Video>>({});

  React.useEffect(() => {
    const update = () => setHistoryIds(getHistory().slice(0, MAX_HISTORY_VIDEOS));
    window.addEventListener('mk-history-updated', update);
    return () => window.removeEventListener('mk-history-updated', update);
  }, []);

  React.useEffect(() => {
    const missing = historyIds.slice(0, MAX_HISTORY_VIDEOS).filter(
      (id) => !videos.some((v) => v.id === id) && !resolvedMap[id]
    );
    if (missing.length === 0) return;

    let cancelled = false;
    Promise.allSettled(
      missing.map(async (id) => {
        const raw = await fetchVideoByIdAcrossFirebases(id);
        if (!raw || (!raw.embedUrl && !raw.websiteUrl && !raw.targetUrl)) return null;
        return {
          id,
          thumbnailUrl: (raw.thumbnailUrl as string) || '',
          embedUrl: ((raw.embedUrl as string) || '').trim(),
          websiteUrl: (((raw.websiteUrl as string) || (raw.targetUrl as string) || '')).trim(),
          title: (raw.title as string) || 'Untitled video',
          sourceName: (raw.sourceName as string) || 'Marketify',
          duration: (raw.duration as string) || '',
          status: (raw.status as Video['status']) || 'active',
          views: typeof raw.views === 'number' ? raw.views : 0,
          likes: typeof raw.likes === 'number' ? raw.likes : 0,
          commentsCount: typeof raw.commentsCount === 'number' ? raw.commentsCount : 0,
          createdAt: (raw.createdAt as number) || (raw.updatedAt as number) || 0,
          updatedAt: (raw.updatedAt as number) || (raw.createdAt as number) || 0
        } as Video;
      })
    ).then((results) => {
      if (cancelled) return;
      const additions: Record<string, Video> = {};
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value) {
          additions[r.value.id] = r.value;
        }
      }
      if (Object.keys(additions).length > 0) {
        setResolvedMap((prev) => ({ ...prev, ...additions }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [historyIds, videos, resolvedMap]);

  const historyVideos = historyIds
    .slice(0, MAX_HISTORY_VIDEOS)
    .map((id) => videos.find((v) => v.id === id) || resolvedMap[id])
    .filter((v): v is Video => v !== undefined && v.status === 'active')
    .slice(0, MAX_HISTORY_VIDEOS);

  return (
    <div className="min-h-screen w-full bg-white dark:bg-ink">
      <Header />
      <main className="mx-auto w-full max-w-[1100px] px-3 pb-28 sm:pb-32 pt-3">
        <BannerAd />

        <div className="my-3 flex items-center gap-2 border-b border-black/10 pb-3 dark:border-white/10">
          <ClockIcon size={22} className="text-blue-400" />
          <h1 className="text-[18px] font-bold text-[#0f0f0f] dark:text-white">
            Watch History
          </h1>
        </div>

        {loading && (
          <div className="space-y-6">
            <div className="animate-pulse w-full rounded-xl bg-black/10 dark:bg-white/10" style={{ aspectRatio: '16 / 9' }} />
          </div>
        )}

        {!loading && historyVideos.length === 0 && (
          <div className="py-16 text-center">
            <p className="text-[15px] text-[#606060] dark:text-white/60">
              You haven't watched any videos yet.
            </p>
            <Link to="/" className="mt-2 inline-block text-sm font-medium text-brand">
              Browse videos
            </Link>
          </div>
        )}

        <div className="space-y-3">
          {historyVideos.map((video, index) => (
            <div key={video.id} className="space-y-1.5">
              <VideoCard video={video} priority={index < 2} />
              <BannerAd />
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
