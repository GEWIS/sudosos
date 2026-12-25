import { TILL_IDLE_MS } from '@sudosos/api';
import { useRepeat } from '@sudosos/ui';
import { useState } from 'react';

const REFRESH_MS = 250;

export const IDLE_SECONDS = TILL_IDLE_MS / 1_000;

function secondsFrom(msLeft: number | null): number | null {
  if (msLeft === null) return null;
  return Math.min(IDLE_SECONDS, Math.max(0, Math.ceil(msLeft / 1_000)));
}

export function useIdleSeconds(idleMsLeft: () => number | null, running: boolean): number {
  const [seconds, setSeconds] = useState(() => secondsFrom(idleMsLeft()) ?? IDLE_SECONDS);
  useRepeat(running ? REFRESH_MS : null, () => {
    const next = secondsFrom(idleMsLeft());
    if (next !== null) setSeconds(next);
  });
  return seconds;
}
