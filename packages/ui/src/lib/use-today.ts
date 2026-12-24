import { useEffect, useState, useSyncExternalStore } from 'react';

const CHECK_MS = 60_000;
const NOW_STEP_MS = 10_000;

function startOfToday(): number {
  return new Date().setHours(0, 0, 0, 0);
}

function watchDay(onCheck: () => void): () => void {
  let handle: number;
  const wait = () => {
    const now = Date.now();
    const midnight = new Date(now).setHours(24, 0, 0, 0);
    handle = window.setTimeout(
      () => {
        onCheck();
        wait();
      },
      Math.min(midnight - now, CHECK_MS),
    );
  };
  wait();
  return () => window.clearTimeout(handle);
}

export function useToday(): number {
  return useSyncExternalStore(watchDay, startOfToday);
}

export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const handle = window.setInterval(() => setNow(Date.now()), NOW_STEP_MS);
    return () => window.clearInterval(handle);
  }, []);
  return now;
}
