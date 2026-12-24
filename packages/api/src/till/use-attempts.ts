import { useCallback, useLayoutEffect, useRef } from 'react';

export function useAttempts(): {
  begin: () => () => boolean;
  cancel: () => void;
} {
  const latestRef = useRef(0);

  const cancel = useCallback(() => {
    latestRef.current += 1;
  }, []);

  const begin = useCallback(() => {
    latestRef.current += 1;
    const attempt = latestRef.current;
    return () => latestRef.current === attempt;
  }, []);

  useLayoutEffect(() => cancel, [cancel]);

  return { begin, cancel };
}
