import React, { createContext, useContext, useEffect, useState } from 'react';

export type WallpaperTheme = 'gold' | 'silver';

interface ThemeValue {
  theme: WallpaperTheme;
  toggleTheme: () => void;
}

const STORAGE_KEY = 'mk-wallpaper-v2';
const ThemeContext = createContext<ThemeValue>({ theme: 'gold', toggleTheme: () => {} });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<WallpaperTheme>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'silver' ? 'silver' : 'gold';
    } catch {
      return 'gold';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    // Both wallpapers are bright light-toned images, so keep dark class off
    // to ensure crisp dark foreground text stays readable everywhere.
    root.classList.remove('dark');
    root.setAttribute('data-wallpaper', theme);
    root.style.colorScheme = 'light';
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {}
  }, [theme]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        toggleTheme: () => setTheme((t) => (t === 'gold' ? 'silver' : 'gold'))
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
