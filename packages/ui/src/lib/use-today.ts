import { useSyncExternalStore } from 'react';

const CHECK_MS = 60_000;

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
