import { useEffect, useState } from 'react';

// Shared 30s clock ticker so all video cards & headers stay synced to the
// existing 10-minute view/like calculation boundary with only one timer.
let currentNow = Date.now();
let timerId: number | null = null;
const listeners = new Set<(value: number) => void>();

function startTicker() {
  if (timerId !== null || typeof window === 'undefined') return;
  currentNow = Date.now();
  timerId = window.setInterval(() => {
    currentNow = Date.now();
    listeners.forEach((cb) => cb(currentNow));
  }, 30_000);
}

function stopTickerIfIdle() {
  if (listeners.size === 0 && timerId !== null && typeof window !== 'undefined') {
    window.clearInterval(timerId);
    timerId = null;
  }
}

export function usePeriodicNow(): number {
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    listeners.add(setNow);
    startTicker();
    return () => {
      listeners.delete(setNow);
      stopTickerIfIdle();
    };
  }, []);

  return now;
}
