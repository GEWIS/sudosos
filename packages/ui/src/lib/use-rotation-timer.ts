import { useEffect, useLayoutEffect, useRef } from 'react';

export function useRotationTimer(
  delayMs: number | null,
  onAdvance: () => void,
  resetKey?: number | string,
): void {
  const onAdvanceRef = useRef(onAdvance);

  useLayoutEffect(() => {
    onAdvanceRef.current = onAdvance;
  });

  useEffect(() => {
    if (delayMs === null || !Number.isFinite(delayMs) || delayMs <= 0) return;
    const handle = window.setTimeout(() => onAdvanceRef.current(), delayMs);
    return () => window.clearTimeout(handle);
  }, [delayMs, resetKey]);
}
