import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const SECOND_MS = 1_000;

function useNewest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

export function useLatest<T>(value: T): () => T {
  const ref = useNewest(value);
  return useCallback(() => ref.current, [ref]);
}

export function useCountdown({
  running,
  from,
  onTick,
  onZero,
}: {
  running: boolean;
  from: number;
  onTick?: (left: number) => void;
  onZero: () => void;
}): number {
  const onTickRef = useNewest(onTick);
  const onZeroRef = useNewest(onZero);
  const [progress, setProgress] = useState({ from, passed: 0 });

  useEffect(() => {
    if (!running) return;
    if (from <= 0) {
      const timer = window.setTimeout(() => onZeroRef.current(), 0);
      return () => window.clearTimeout(timer);
    }
    let seconds = 0;
    const timer = window.setInterval(() => {
      seconds += 1;
      setProgress({ from, passed: seconds });
      if (seconds < from) {
        onTickRef.current?.(from - seconds);
        return;
      }
      window.clearInterval(timer);
      onZeroRef.current();
    }, SECOND_MS);
    return () => {
      window.clearInterval(timer);
      setProgress({ from, passed: 0 });
    };
  }, [running, from, onTickRef, onZeroRef]);

  const passed = progress.from === from ? progress.passed : 0;
  return running ? Math.max(0, from - passed) : Math.max(0, from);
}

export function useRepeat(delayMs: number | null, onTick: () => void): void {
  const onTickRef = useNewest(onTick);

  useEffect(() => {
    if (delayMs === null) return;
    const timer = window.setInterval(() => onTickRef.current(), delayMs);
    return () => window.clearInterval(timer);
  }, [delayMs, onTickRef]);
}
