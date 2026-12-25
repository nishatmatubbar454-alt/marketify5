import React from 'react';
import { useLocation } from 'react-router-dom';
import { AlertTriangleIcon, Lock } from 'lucide-react';
import { isDirectLink } from '../utils/helpers';
import { useAppLock } from '../contexts/AppLockContext';
import { useAds } from '../hooks/useAds';
import {
  extractActiveSmartLinks,
  isPlayerSmartLinkDone,
  isSmartLinkAllowedNow,
  markPlayerSmartLinkDone,
  triggerSmartLinkRedirect
} from '../utils/smartLink';

interface EmbedPlayerProps {
  src: string;
  title: string;
  poster?: string;
  videoId?: string;
}

export function extractEmbedUrl(url: string): string {
  if (!url) return '';
  let processed = url.trim();

  // If user pasted full iframe tag: <iframe src="..." ...>
  if (processed.includes('<iframe') || processed.includes('src=')) {
    const srcMatch = processed.match(/src=["']([^"']+)["']/i);
    if (srcMatch && srcMatch[1]) {
      processed = srcMatch[1].trim();
    }
  }

  // Handle xnxx.tv redirects to xnxx.com
  if (processed.includes('xnxx.tv/')) {
    processed = processed.replace(/xnxx\.tv/g, 'xnxx.com');
  }
  // Convert standard xnxx page links to embedframe links
  if (processed.includes('xnxx.com/video-') && !processed.includes('/embedframe/')) {
    const match = processed.match(/xnxx\.com\/video-([a-zA-Z0-9]+)/);
    if (match && match[1]) {
      return `https://www.xnxx.com/embedframe/${match[1]}`;
    }
  }

  // Handle xvideos page links to embedframe
  if (processed.includes('xvideos.com/video') && !processed.includes('/embedframe/')) {
    const match = processed.match(/xvideos\.com\/video\.?([a-zA-Z0-9_-]+)/);
    if (match && match[1]) {
      return `https://www.xvideos.com/embedframe/${match[1]}`;
    }
  }

  // Convert Google Drive view/open URLs to preview URLs
  if (processed.includes('drive.google.com/file/d/')) {
    const fileIdMatch = processed.match(/\/file\/d\/([^\/\?#]+)/);
    if (fileIdMatch && fileIdMatch[1]) {
      return `https://drive.google.com/file/d/${fileIdMatch[1]}/preview`;
    }
  } else if (processed.includes('drive.google.com/open?id=') || processed.includes('drive.google.com/uc?id=')) {
    const idMatch = processed.match(/id=([^&]+)/);
    if (idMatch && idMatch[1]) {
      return `https://drive.google.com/file/d/${idMatch[1]}/preview`;
    }
  }

  // Convert YouTube watch/shorts/share URLs to embed URLs
  if (processed.includes('youtube.com/watch?v=') || processed.includes('m.youtube.com/watch?v=')) {
    const videoId = processed.split('watch?v=')[1]?.split('&')[0];
    if (videoId) {
      return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1&fs=0`;
    }
  } else if (processed.includes('youtube.com/shorts/')) {
    const videoId = processed.split('shorts/')[1]?.split('?')[0]?.split('/')[0];
    if (videoId) {
      return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1&fs=0`;
    }
  } else if (processed.includes('youtu.be/')) {
    const videoId = processed.split('youtu.be/')[1]?.split('?')[0]?.split('/')[0];
    if (videoId) {
      return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1&fs=0`;
    }
  } else if (processed.includes('vimeo.com/') && !processed.includes('player.vimeo.com/video/')) {
    const vimeoId = processed.split('vimeo.com/')[1]?.split('?')[0]?.split('/')[0];
    if (vimeoId) {
      return `https://player.vimeo.com/video/${vimeoId}?autoplay=1`;
    }
  } else if (processed.includes('dailymotion.com/video/') && !processed.includes('dailymotion.com/embed/video/')) {
    const dailyId = processed.split('dailymotion.com/video/')[1]?.split('?')[0]?.split('/')[0];
    if (dailyId) {
      return `https://www.dailymotion.com/embed/video/${dailyId}?autoplay=1`;
    }
  }

  return processed;
}

const PLAYER_SMARTLINK_DELAY_MS = 30 * 1000;

export function EmbedPlayer({ src, title, poster, videoId }: EmbedPlayerProps) {
  const { isLocked } = useAppLock();
  const { pathname } = useLocation();
  const { smartLinks } = useAds();
  const [iframeLoaded, setIframeLoaded] = React.useState(false);

  const isAdminRoute = pathname.startsWith('/erfan') || pathname.startsWith('/admin');
  const playerKey = videoId || src || title;
  const activeSmartLinks = React.useMemo(
    () => (isAdminRoute ? [] : extractActiveSmartLinks(smartLinks)),
    [smartLinks, isAdminRoute]
  );

  const [playerSmartLinkDone, setPlayerSmartLinkDone] = React.useState<boolean>(() =>
    isPlayerSmartLinkDone(playerKey)
  );
  const [playerArmReady, setPlayerArmReady] = React.useState(false);

  React.useEffect(() => {
    setIframeLoaded(false);
    // Fallback timer so loading overlay never gets stuck if iframe cross-origin suppresses event
    const timer = setTimeout(() => {
      setIframeLoaded(true);
    }, 2200);
    return () => clearTimeout(timer);
  }, [src]);

  React.useEffect(() => {
    const alreadyDone = isPlayerSmartLinkDone(playerKey);
    setPlayerSmartLinkDone(alreadyDone);
    setPlayerArmReady(false);

    if (alreadyDone || isAdminRoute || isLocked || !src) return;

    // Wait exactly 30 seconds after video starts before allowing the 1-time player Smart Link click
    const armTimer = window.setTimeout(() => {
      if (!isPlayerSmartLinkDone(playerKey)) {
        setPlayerArmReady(true);
      }
    }, PLAYER_SMARTLINK_DELAY_MS);

    return () => window.clearTimeout(armTimer);
  }, [playerKey, isAdminRoute, isLocked, src]);

  React.useEffect(() => {
    const exitFs = () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      if ((document as any).webkitFullscreenElement) {
        (document as any).webkitExitFullscreen?.();
      }
    };
    document.addEventListener('fullscreenchange', exitFs);
    document.addEventListener('webkitfullscreenchange', exitFs);
    return () => {
      document.removeEventListener('fullscreenchange', exitFs);
      document.removeEventListener('webkitfullscreenchange', exitFs);
    };
  }, []);

  const handlePlayerOneTimeSmartLinkClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (activeSmartLinks.length === 0 || isAdminRoute) return;
    if (!isSmartLinkAllowedNow(Date.now())) return;

    markPlayerSmartLinkDone(playerKey);
    setPlayerSmartLinkDone(true);
    setPlayerArmReady(false);

    const returnTarget = window.location.pathname + window.location.search + window.location.hash;
    triggerSmartLinkRedirect(activeSmartLinks, returnTarget, false);
  };

  // If app is locked: completely unmount iframe and video so NO background playback/audio occurs
  if (isLocked) {
    return (
      <div
        data-no-smartlink="true"
        className="relative w-full bg-black flex flex-col items-center justify-center overflow-hidden"
        style={{ aspectRatio: '16 / 9' }}
      >
        {poster && (
          <img
            src={poster}
            alt=""
            className="absolute inset-0 h-full w-full object-cover opacity-20 blur-sm pointer-events-none"
          />
        )}
        <div className="relative z-10 flex flex-col items-center text-white/80 p-4 text-center select-none">
          <div className="grid h-12 w-12 place-items-center rounded-full bg-red-600/20 border border-red-500/50 text-red-500 shadow-[0_0_20px_rgba(239,68,68,0.35)]">
            <Lock size={22} className="stroke-[2.2]" />
          </div>
          <p className="mt-2.5 text-[13px] font-semibold text-white/90">অ্যাপ লক থাকার কারণে ভিডিও বন্ধ রয়েছে</p>
          <p className="mt-0.5 text-[11px] text-white/50">লক আনলক করলে ভিডিও আবার চালু হবে</p>
        </div>
      </div>
    );
  }

  if (!src) {
    return (
      <div
        data-no-smartlink="true"
        className="flex aspect-video w-full items-center justify-center gap-2 bg-black px-6 text-center text-sm text-white/60"
      >
        <AlertTriangleIcon size={16} />
        This video has no embed URL yet.
      </div>
    );
  }

  const isDirect = isDirectLink(src) || src.match(/\.(mp4|webm|ogg|mov|m3u8)([\?#]|$)/i);
  const embedSrc = extractEmbedUrl(src);
  const showOneTimeClickShield =
    !isAdminRoute && !playerSmartLinkDone && playerArmReady && activeSmartLinks.length > 0;

  return (
    <div
      data-no-smartlink="true"
      className="relative w-full bg-black overflow-hidden"
      style={{ aspectRatio: '16 / 9' }}
    >
      {/* Visual poster backdrop with revolving spinner while player initializes */}
      {!iframeLoaded && !isDirect && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black transition-opacity duration-300">
          {poster && (
            <img
              src={poster}
              alt=""
              className="absolute inset-0 h-full w-full object-cover opacity-40 blur-[2px]"
            />
          )}
          <div className="relative z-10 flex items-center justify-center text-white">
            <div className="h-10 w-10 animate-spin rounded-full border-[3px] border-white/20 border-t-white" />
          </div>
        </div>
      )}

      {isDirect ? (
        <video
          src={src}
          poster={poster}
          controls
          controlsList="nofullscreen nodownload"
          disablePictureInPicture
          playsInline
          autoPlay
          preload="metadata"
          className="absolute inset-0 h-full w-full object-contain bg-black"
        />
      ) : (
        <div className="absolute inset-0 w-full h-full bg-black">
          <iframe
            src={embedSrc}
            title={title}
            frameBorder={0}
            loading="eager"
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-forms"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            onLoad={() => setIframeLoaded(true)}
            className="absolute inset-0 h-full w-full border-0 bg-black"
          />
        </div>
      )}

      {/* Invisible 1-time Smart Link layer: activates 30s after video opens, triggers ONCE on click, then disappears forever */}
      {showOneTimeClickShield && (
        <div
          aria-hidden="true"
          onClick={handlePlayerOneTimeSmartLinkClick}
          className="absolute inset-0 z-20 bg-transparent cursor-pointer"
        />
      )}
    </div>
  );
}
