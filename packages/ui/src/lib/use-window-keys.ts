import { useEffect, useLayoutEffect, useRef } from 'react';

export function useWindowKeys(onKey: (event: KeyboardEvent) => void): void {
  const onKeyRef = useRef(onKey);

  useLayoutEffect(() => {
    onKeyRef.current = onKey;
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyRef.current(event);
    window.addEventListener('keydown', listener, { capture: true });
    return () => window.removeEventListener('keydown', listener, { capture: true });
  }, []);
}
