import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftIcon,
  BookmarkIcon,
  ClockIcon,
  FlameIcon,
  HandshakeIcon,
  HomeIcon,
  MenuIcon,
  MoonIcon,
  PhoneCallIcon,
  PlayIcon,
  SearchIcon,
  SendIcon,
  SunIcon,
  TrendingUpIcon,
  XIcon,
  Download,
  Smartphone,
  Share,
  PlusSquare
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { ensureFullCatalogLoaded, useVideos } from '../hooks/useVideos';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { LockHeaderButton } from './lock/LockHeaderButton';
import { formatViews, getVideoCalculatedViews, timeAgo } from '../utils/format';
import { getContactLink, getOptimizedThumbnail, getTelegramLink } from '../utils/helpers';
import { usePeriodicNow } from '../hooks/usePeriodicNow';
import { FALLBACK_SITE_LOGO, useSiteLogo } from '../utils/siteLogo';
import type { Video } from '../types';

export function Header() {
  const { theme, toggleTheme } = useTheme();
  const { logoUrl } = useSiteLogo();
  const { videos } = useVideos();
  const { triggerInstall, showGuideModal, setShowGuideModal, isIOS } = usePWAInstall();
  const now = usePeriodicNow();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const [term, setTerm] = useState(searchParams.get('q') || '');
  const navigate = useNavigate();

  React.useEffect(() => {
    const closeSearch = () => setSearchOpen(false);
    window.addEventListener('mk-close-search', closeSearch);
    return () => window.removeEventListener('mk-close-search', closeSearch);
  }, []);

  // Instant live filtered video search results
  const liveResults = useMemo(() => {
    const active = videos.filter((v) => v.status === 'active');
    const q = term.trim().toLowerCase();
    if (!q) {
      // If search input is empty, provide top 6 latest/trending videos as suggestions
      return active.slice(0, 6);
    }

    const words = q.split(/\s+/).filter(Boolean);
    return active
      .filter((v) => {
        const title = (v.title || '').toLowerCase();
        const source = (v.sourceName || '').toLowerCase();
        // Check if full query or all words match
        if (title.includes(q) || source.includes(q)) return true;
        return words.every((w) => title.includes(w) || source.includes(w));
      })
      .sort((a, b) => {
        const aTitle = (a.title || '').toLowerCase();
        const bTitle = (b.title || '').toLowerCase();
        // Prioritize exact or start match
        if (aTitle.startsWith(q) && !bTitle.startsWith(q)) return -1;
        if (!aTitle.startsWith(q) && bTitle.startsWith(q)) return 1;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
  }, [videos, term]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const query = term.trim();
    if (query) {
      navigate(`/?q=${encodeURIComponent(query)}`);
    } else {
      navigate('/');
    }
    setSearchOpen(false);
  };

  const handleSelectVideo = (videoId: string) => {
    setSearchOpen(false);
    const targetVideo = videos.find((v) => v.id === videoId);
    navigate(`/video/${videoId}`, { state: { video: targetVideo } });
  };

  const handleClearSearch = () => {
    setTerm('');
  };

  return (
    <>
      <header className="sticky top-0 z-40 mk-header-surface border-b transition-colors">
        <div className="mx-auto flex h-16 sm:h-20 w-full max-w-[1100px] items-center gap-2 px-3">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            className="grid h-10 w-10 place-items-center rounded-full text-[#0f0f0f] dark:text-white transition-all duration-100 ease-out hover:bg-black/5 dark:hover:bg-white/10 active:scale-90 shrink-0"
          >
            {menuOpen ? <XIcon size={24} /> : <MenuIcon size={24} />}
          </button>

          <Link to="/" className="-ml-3 flex items-center active:scale-[0.98] transition-transform flex-1 min-w-0" aria-label="Marketify home">
            <img
              src={logoUrl}
              alt="Marketify"
              onError={(e) => {
                const img = e.currentTarget as HTMLImageElement;
                if (img.src !== FALLBACK_SITE_LOGO) {
                  img.src = FALLBACK_SITE_LOGO;
                }
              }}
              className="h-14 sm:h-[68px] w-auto max-w-[205px] sm:max-w-[300px] object-contain object-left drop-shadow-sm"
            />
          </Link>

          <LockHeaderButton />

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'gold' ? 'silver' : 'gold'} wallpaper`}
            className="flex h-7 w-[54px] items-center rounded-full bg-black/10 dark:bg-[#2a2a2a] px-1 active:scale-95 transition-all"
          >
            <span
              className={`grid h-5 w-5 place-items-center rounded-full shadow-sm transition-transform duration-200 ease-out ${
                theme === 'gold' ? 'translate-x-[26px] bg-white text-[#0f0f0f]' : 'translate-x-0 bg-white text-amber-500'
              }`}
            >
              {theme === 'gold' ? <MoonIcon size={12} /> : <SunIcon size={12} />}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSearchOpen(true);
              setTerm(searchParams.get('q') || '');
              void ensureFullCatalogLoaded();
            }}
            aria-label="Search videos"
            className="grid h-10 w-10 place-items-center rounded-full text-[#0f0f0f] dark:text-white transition-all duration-100 ease-out hover:bg-black/5 dark:hover:bg-white/10 active:scale-90"
          >
            <SearchIcon size={22} />
          </button>
        </div>
        <div className="mk-header-glow-line" aria-hidden="true">
          <span className="mk-header-beam mk-header-beam-green" />
          <span className="mk-header-beam mk-header-beam-gold" />
          <span className="mk-header-beam mk-header-beam-red" />
        </div>
      </header>

      {/* Live Search Modal Overlay */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 mk-wallpaper-overlay text-[#0f0f0f] flex flex-col animate-in fade-in duration-150">
          {/* Top Search Input Bar */}
          <div className="relative mk-header-surface border-b">
            <div className="mx-auto flex h-14 w-full max-w-[1100px] items-center gap-2 px-2.5">
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Back"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#0f0f0f] hover:bg-black/5 active:scale-90 transition-all"
              >
                <ArrowLeftIcon size={22} />
              </button>
              <form onSubmit={submitSearch} className="relative flex flex-1 items-center rounded-full bg-white/75 px-3.5 py-1.5 ring-1 ring-black/10 focus-within:ring-2 focus-within:ring-brand">
                <SearchIcon size={18} className="text-black/50 shrink-0 mr-2" />
                <input
                  autoFocus
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                  placeholder="Search"
                  className="w-full bg-transparent text-sm text-[#0f0f0f] placeholder:text-black/45 focus:outline-none"
                />
                {term && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    aria-label="Clear search"
                    className="grid h-6 w-6 place-items-center rounded-full text-black/50 hover:text-black hover:bg-black/10"
                  >
                    <XIcon size={14} />
                  </button>
                )}
              </form>
            </div>
            <div className="mk-header-glow-line" aria-hidden="true">
              <span className="mk-header-beam mk-header-beam-green" />
              <span className="mk-header-beam mk-header-beam-gold" />
              <span className="mk-header-beam mk-header-beam-red" />
            </div>
          </div>

          {/* Search Content & Live Results */}
          <div className="flex-1 overflow-y-auto p-3 pb-28 sm:pb-32 max-w-[1100px] mx-auto w-full">
            {term.trim() ? (
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-medium text-black/70 dark:text-white/70">
                  {liveResults.length > 0
                    ? `"${term}" এর জন্য পাওয়া ফলাফল (${liveResults.length})`
                    : `"${term}" দিয়ে কোনো ভিডিও পাওয়া যায়নি`}
                </span>
                {liveResults.length > 0 && (
                  <button
                    type="button"
                    onClick={submitSearch}
                    className="text-xs font-semibold text-brand hover:underline"
                  >
                    ফিডে সব দেখুন &rarr;
                  </button>
                )}
              </div>
            ) : (
              <div className="mb-3 flex items-center gap-1.5 text-xs font-medium text-black/50 dark:text-white/50">
                <TrendingUpIcon size={14} className="text-brand" />
                <span>সাম্প্রতিক ও জনপ্রিয় ভিডিওসমূহ:</span>
              </div>
            )}

            {/* List of Video Suggestions / Live Results */}
            {liveResults.length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {liveResults.map((v: Video) => (
                  <div
                    key={v.id}
                    data-smartlink-target={`/video/${v.id}`}
                    onClick={() => handleSelectVideo(v.id)}
                    className="flex cursor-pointer items-center gap-3 rounded-xl mk-card-surface hover:brightness-[0.98] group p-2 transition-all shadow-sm"
                  >
                    {/* Thumbnail */}
                    <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-lg bg-neutral-200 dark:bg-neutral-800">
                      {v.thumbnailUrl ? (
                        <img
                          src={getOptimizedThumbnail(v.thumbnailUrl)}
                          alt=""
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      ) : (
                        <div className="grid h-full w-full place-items-center bg-neutral-200 dark:bg-neutral-900 text-black/40 dark:text-white/40">
                          <PlayIcon size={18} />
                        </div>
                      )}
                      <span className="absolute inset-0 grid place-items-center bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity">
                        <PlayIcon size={16} fill="white" className="text-white drop-shadow" />
                      </span>
                    </div>

                    {/* Meta */}
                    <div className="min-w-0 flex-1">
                      <h4 className="line-clamp-2 text-[13px] font-medium text-[#0f0f0f] dark:text-white group-hover:text-brand leading-snug">
                        {v.title}
                      </h4>
                      <p className="mt-1 text-[11px] text-[#606060] dark:text-white/50 truncate">
                        {v.sourceName ? `${v.sourceName} • ` : ''}
                        {formatViews(getVideoCalculatedViews(v, now))} • {timeAgo(v.createdAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-12 text-center">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-black/5 dark:bg-white/5 text-black/40 dark:text-white/40 mb-3">
                  <SearchIcon size={24} />
                </div>
                <p className="text-sm font-medium text-[#0f0f0f] dark:text-white/80">কোনো ফলাফল পাওয়া যায়নি</p>
                <p className="text-xs text-[#606060] dark:text-white/40 mt-1">অন্য কোনো কি-ওয়ার্ড দিয়ে আবার চেষ্টা করুন</p>
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="mt-4 inline-block rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-[#0f0f0f]"
                >
                  সার্চ ক্লিয়ার করুন
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Slide-out Menu */}
      {menuOpen && (
        <div className="fixed inset-0 z-[70] flex">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMenuOpen(false)} />
          <aside className="relative flex w-[280px] flex-col bg-white text-[#0f0f0f] dark:bg-[#121212] dark:text-white shadow-2xl">
            <div className="flex h-14 items-center justify-between px-4 border-b border-black/10 dark:border-white/10">
              <Link to="/" onClick={() => setMenuOpen(false)} className="flex items-center" aria-label="Marketify home">
                <img
                  src={logoUrl}
                  alt="Marketify"
                  onError={(e) => {
                    const img = e.currentTarget as HTMLImageElement;
                    if (img.src !== FALLBACK_SITE_LOGO) {
                      img.src = FALLBACK_SITE_LOGO;
                    }
                  }}
                  className="h-12 sm:h-14 w-auto max-w-[200px] object-contain drop-shadow-sm"
                />
              </Link>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close menu"
                className="grid h-8 w-8 place-items-center rounded-full text-black/60 hover:bg-black/5 dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <XIcon size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-3 px-2 space-y-1">
              <Link
                to="/"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-4 rounded-lg px-3 py-3 text-[15px] font-medium text-[#0f0f0f] hover:bg-black/5 dark:text-white dark:hover:bg-white/10"
              >
                <HomeIcon size={20} className="text-brand" />
                Home
              </Link>
              <Link
                to="/trending"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-4 rounded-lg px-3 py-3 text-[15px] font-medium text-[#0f0f0f] hover:bg-black/5 dark:text-white/90 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <FlameIcon size={20} className="text-orange-500" />
                Trending
              </Link>
              <Link
                to="/history"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-4 rounded-lg px-3 py-3 text-[15px] font-medium text-[#0f0f0f] hover:bg-black/5 dark:text-white/90 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <ClockIcon size={20} className="text-blue-500 dark:text-blue-400" />
                History
              </Link>
              <Link
                to="/favorites"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-4 rounded-lg px-3 py-3 text-[15px] font-medium text-[#0f0f0f] hover:bg-black/5 dark:text-white/90 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <BookmarkIcon size={20} className="text-red-500 dark:text-red-400" />
                Favorite
              </Link>

              <div className="my-2 border-t border-black/10 dark:border-white/10 pt-2"></div>

              <a
                href={getTelegramLink()}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-4 rounded-lg px-3 py-3 text-[15px] font-medium text-[#0f0f0f] hover:bg-black/5 dark:text-white/90 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <SendIcon size={20} className="text-sky-500 dark:text-sky-400" />
                Telegram
              </a>
              <a
                href={getContactLink()}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-4 rounded-lg px-3 py-3 text-[15px] font-medium text-[#0f0f0f] hover:bg-black/5 dark:text-white/90 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <PhoneCallIcon size={20} className="text-green-600 dark:text-green-400" />
                Contact
              </a>

              {/* In-App Download / Install Button right inside the menu drawer */}
              <div className="pt-2 pb-1 px-1">
                <a
                  href="https://marketify.apk5y.workers.dev/"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setMenuOpen(false)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-[#ff7a18] via-[#ea580c] to-[#c2410c] px-3.5 py-3 text-white shadow-md hover:brightness-110 active:scale-[0.98] transition-all"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="grid h-8 w-8 place-items-center rounded-lg bg-white/20">
                      <Download size={18} className="stroke-[2.5]" />
                    </div>
                    <div className="text-left leading-tight">
                      <div className="text-[13px] font-bold text-white">অ্যাপ ডাউনলোড করুন</div>
                      <div className="text-[10px] text-white/80">ক্লিক করলেই ফোনে ইন্সটল হবে</div>
                    </div>
                  </div>
                  <span className="rounded bg-white/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white">
                    INSTALL
                  </span>
                </a>
              </div>
            </div>

            <Link
              to="/erfan"
              onClick={() => setMenuOpen(false)}
              className="border-t border-black/10 dark:border-white/15 p-4 text-center text-[11px] text-black/50 dark:text-white/40 flex flex-col gap-0.5 hover:opacity-80 active:opacity-60 transition-opacity cursor-pointer select-none"
            >
              <span>Marketify Portal v2.0</span>
              <span className="text-[9px] opacity-40">Admin Panel Access</span>
            </Link>
          </aside>
        </div>
      )}

      {/* Install Instructions Guide Modal */}
      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-sm rounded-2xl bg-[#1c1c1e] text-white p-5 border border-white/10 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <div className="h-9 w-9 rounded-xl overflow-hidden bg-black border border-amber-500/40 p-0.5">
                  <img
                    src="/app-logo.png"
                    alt="Marketify"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src =
                        'https://i.ibb.co/fVgpTyRP/file-00000000db7881fab842b1c05ce63eaa.png';
                    }}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div>
                  <h4 className="font-bold text-[15px] leading-tight">Marketify অ্যাপ ডাউনলোড</h4>
                  <p className="text-[11px] text-white/60">মোবাইল স্ক্রিনে সহজে যোগ করুন</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="grid h-7 w-7 place-items-center rounded-full text-white/60 hover:text-white"
              >
                <XIcon size={18} />
              </button>
            </div>

            <div className="py-4 space-y-3 text-[13px] text-white/80">
              {isIOS ? (
                <>
                  <div className="flex items-start gap-3 rounded-xl bg-white/5 p-3">
                    <Share size={20} className="text-sky-400 shrink-0 mt-0.5" />
                    <p>
                      ১. Safari ব্রাউজারের নিচে থাকা <strong className="text-white">Share</strong> বাটনে চাপুন।
                    </p>
                  </div>
                  <div className="flex items-start gap-3 rounded-xl bg-white/5 p-3">
                    <PlusSquare size={20} className="text-amber-400 shrink-0 mt-0.5" />
                    <p>
                      ২. নিচে স্ক্রোল করে <strong className="text-white">Add to Home Screen</strong> চাপুন।
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-start gap-3 rounded-xl bg-white/5 p-3">
                    <Smartphone size={20} className="text-amber-400 shrink-0 mt-0.5" />
                    <p>
                      ১. ব্রাউজারের উপরে ডানদিকের ৩টি ডট (<strong className="text-white">⋮</strong>) মেনুতে চাপুন।
                    </p>
                  </div>
                  <div className="flex items-start gap-3 rounded-xl bg-white/5 p-3">
                    <Download size={20} className="text-green-400 shrink-0 mt-0.5" />
                    <p>
                      ২. <strong className="text-white">Install app</strong> অথবা <strong className="text-white">Add to Home screen</strong> চাপলেই ডাউনলোড সম্পন্ন হবে।
                    </p>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full rounded-xl bg-gradient-to-r from-[#ff7a18] to-[#ea580c] py-2.5 text-sm font-bold text-white shadow-md active:scale-95 transition-all"
            >
              ঠিক আছে
            </button>
          </div>
        </div>
      )}
    </>
  );
}
