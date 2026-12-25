import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Home, Flame, Clock, Heart } from 'lucide-react';

function isTextInputElement(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type?.toLowerCase() || 'text';
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'range', 'color'].includes(type);
  }
  return false;
}

export function BottomNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const isMobileViewport = () =>
      window.innerWidth <= 900 || window.matchMedia('(pointer: coarse)').matches;

    const vv = window.visualViewport;
    let maxHeight = vv ? vv.height : window.innerHeight;
    let lastHeight = maxHeight;
    let inputFocused = isTextInputElement(document.activeElement);
    let focusOutTimer: number | null = null;

    const syncVisibility = () => {
      if (!isMobileViewport()) {
        setKeyboardOpen(false);
        return;
      }
      const currentHeight = vv ? vv.height : window.innerHeight;
      const shrunk = maxHeight - currentHeight > 120;
      setKeyboardOpen(shrunk || inputFocused);
    };

    const handleResize = () => {
      const currentHeight = vv ? vv.height : window.innerHeight;
      if (currentHeight > maxHeight) {
        maxHeight = currentHeight;
      }
      // On Android, dismissing the keyboard often leaves the input focused;
      // detect the sudden viewport height rebound so BottomNav reappears immediately.
      if (currentHeight - lastHeight > 100) {
        inputFocused = false;
      }
      lastHeight = currentHeight;
      syncVisibility();
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (focusOutTimer !== null) {
        window.clearTimeout(focusOutTimer);
        focusOutTimer = null;
      }
      if (isTextInputElement(e.target)) {
        inputFocused = true;
        syncVisibility();
      }
    };

    const handleFocusOut = () => {
      if (focusOutTimer !== null) {
        window.clearTimeout(focusOutTimer);
      }
      focusOutTimer = window.setTimeout(() => {
        inputFocused = isTextInputElement(document.activeElement);
        syncVisibility();
      }, 100);
    };

    const handleOrientation = () => {
      window.setTimeout(() => {
        const h = vv ? vv.height : window.innerHeight;
        maxHeight = h;
        lastHeight = h;
        syncVisibility();
      }, 250);
    };

    syncVisibility();

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleOrientation);
    if (vv) {
      vv.addEventListener('resize', handleResize);
    }

    return () => {
      if (focusOutTimer !== null) window.clearTimeout(focusOutTimer);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleOrientation);
      if (vv) {
        vv.removeEventListener('resize', handleResize);
      }
    };
  }, []);

  // Hide on admin panel routes or while mobile keyboard is open
  if (location.pathname.startsWith('/erfan') || keyboardOpen) {
    return null;
  }

  const handleTabClick = (targetPath: string) => {
    window.dispatchEvent(new Event('mk-close-search'));
    if (location.pathname === targetPath) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleCenterClick = () => {
    window.dispatchEvent(new Event('mk-close-search'));
    if (location.pathname === '/') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      navigate('/');
    }
  };

  return (
    <nav
      aria-label="Bottom Navigation"
      className="fixed bottom-2 sm:bottom-3 inset-x-0 z-[60] px-2 sm:px-3 flex justify-center pointer-events-none select-none"
    >
      <div className="pointer-events-auto w-full max-w-[340px] sm:max-w-[370px] mk-nav-surface rounded-full px-2.5 py-1 sm:py-1.5 shadow-[0_8px_24px_rgba(40,25,10,0.14)] border flex items-center justify-between relative transition-all">
        
        {/* Left: Home & Trending */}
        <div className="flex items-center justify-around flex-1 pr-0.5">
          {/* 1. Home */}
          <NavLink
            to="/"
            end
            onClick={() => handleTabClick('/')}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center min-w-[46px] py-0.5 transition-all duration-150 active:scale-90 group ${
                isActive
                  ? 'text-[#d97706] dark:text-[#f59e0b]'
                  : 'text-[#736c64] hover:text-[#2c2723] dark:text-[#9e9a94] dark:hover:text-white'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <div
                  className={`p-0.5 transition-transform duration-150 group-hover:scale-110 ${
                    isActive ? 'scale-105' : ''
                  }`}
                >
                  <Home
                    size={17}
                    strokeWidth={isActive ? 2.5 : 2}
                    className={isActive ? 'fill-[#d97706]/15 dark:fill-[#f59e0b]/20' : ''}
                  />
                </div>
                <span className={`text-[9.5px] leading-tight mt-0.5 tracking-tight ${isActive ? 'font-bold' : 'font-medium'}`}>
                  Home
                </span>
              </>
            )}
          </NavLink>

          {/* 2. Trending */}
          <NavLink
            to="/trending"
            onClick={() => handleTabClick('/trending')}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center min-w-[46px] py-0.5 transition-all duration-150 active:scale-90 group ${
                isActive
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'text-[#736c64] hover:text-[#2c2723] dark:text-[#9e9a94] dark:hover:text-white'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <div
                  className={`p-0.5 transition-transform duration-150 group-hover:scale-110 ${
                    isActive ? 'scale-105' : ''
                  }`}
                >
                  <Flame
                    size={17}
                    strokeWidth={isActive ? 2.5 : 2}
                    className={isActive ? 'fill-[#ea580c]/15 dark:fill-[#fb923c]/20' : ''}
                  />
                </div>
                <span className={`text-[9.5px] leading-tight mt-0.5 tracking-tight ${isActive ? 'font-bold' : 'font-medium'}`}>
                  Trending
                </span>
              </>
            )}
          </NavLink>
        </div>

        {/* Center: Sleek Elevated Emblem with Custom 3D Logo */}
        <div className="relative -top-4 sm:-top-4.5 mx-0.5 shrink-0">
          <button
            type="button"
            data-smartlink-target={location.pathname === '/' ? undefined : '/'}
            onClick={handleCenterClick}
            aria-label="Marketify Hub"
            className="w-12 h-12 sm:w-13 sm:h-13 rounded-full border-[2.5px] border-[#c98e28] dark:border-[#e2a233] bg-[#091224] shadow-[0_4px_16px_rgba(201,142,40,0.4)] hover:shadow-[0_6px_20px_rgba(201,142,40,0.5)] flex items-center justify-center cursor-pointer hover:scale-105 active:scale-90 transition-all duration-150 overflow-hidden p-0 group"
          >
            <img
              src="/app-logo.png"
              alt="Marketify"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src =
                  'https://i.ibb.co/fVgpTyRP/file-00000000db7881fab842b1c05ce63eaa.png';
              }}
              className="w-full h-full object-cover scale-[1.12] group-hover:scale-[1.18] transition-transform duration-150"
            />
          </button>
        </div>

        {/* Right: History & Favourite */}
        <div className="flex items-center justify-around flex-1 pl-0.5">
          {/* 3. History */}
          <NavLink
            to="/history"
            onClick={() => handleTabClick('/history')}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center min-w-[46px] py-0.5 transition-all duration-150 active:scale-90 group ${
                isActive
                  ? 'text-[#2563eb] dark:text-[#60a5fa]'
                  : 'text-[#736c64] hover:text-[#2c2723] dark:text-[#9e9a94] dark:hover:text-white'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <div
                  className={`p-0.5 transition-transform duration-150 group-hover:scale-110 ${
                    isActive ? 'scale-105' : ''
                  }`}
                >
                  <Clock
                    size={17}
                    strokeWidth={isActive ? 2.5 : 2}
                    className={isActive ? 'fill-[#2563eb]/15 dark:fill-[#60a5fa]/20' : ''}
                  />
                </div>
                <span className={`text-[9.5px] leading-tight mt-0.5 tracking-tight ${isActive ? 'font-bold' : 'font-medium'}`}>
                  History
                </span>
              </>
            )}
          </NavLink>

          {/* 4. Favourite */}
          <NavLink
            to="/favorites"
            onClick={() => handleTabClick('/favorites')}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center min-w-[46px] py-0.5 transition-all duration-150 active:scale-90 group ${
                isActive
                  ? 'text-[#e11d48] dark:text-[#fb7185]'
                  : 'text-[#736c64] hover:text-[#2c2723] dark:text-[#9e9a94] dark:hover:text-white'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <div
                  className={`p-0.5 transition-transform duration-150 group-hover:scale-110 ${
                    isActive ? 'scale-105' : ''
                  }`}
                >
                  <Heart
                    size={17}
                    strokeWidth={isActive ? 2.5 : 2}
                    className={isActive ? 'fill-[#e11d48] text-[#e11d48]' : ''}
                  />
                </div>
                <span className={`text-[9.5px] leading-tight mt-0.5 tracking-tight ${isActive ? 'font-bold' : 'font-medium'}`}>
                  Favourite
                </span>
              </>
            )}
          </NavLink>
        </div>

      </div>
    </nav>
  );
}
