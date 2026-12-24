import { useEffect, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { idleDeadline, TILL_IDLE_MS } from './idle.pure';

const ACTIVITY_EVENTS = [
  'pointerdown',
  'pointermove',
  'wheel',
  'scroll',
  'keydown',
  'touchstart',
] as const;

const LISTENER_OPTIONS = { capture: true, passive: true } as const;

export function useIdleTimer({
  enabled,
  idleMs = TILL_IDLE_MS,
  endsAt,
  onIdle,
}: {
  enabled: boolean;
  idleMs?: number;
  endsAt?: number;
  onIdle: () => void;
}): void {
  const onIdleRef = useRef(onIdle);
  const lastActivityRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    onIdleRef.current = onIdle;
  });

  useEffect(() => {
    if (!enabled) {
      lastActivityRef.current = null;
      return;
    }
    let lastActivityAt = (lastActivityRef.current ??= Date.now());
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const timeLeft = () => idleDeadline({ lastActivityAt, idleMs, endsAt }) - Date.now();

    const stop = () => {
      clearTimeout(timeout);
      for (const type of ACTIVITY_EVENTS) {
        window.removeEventListener(type, onActivity, LISTENER_OPTIONS);
      }
    };

    const expire = () => {
      stop();
      onIdleRef.current();
    };

    function onActivity() {
      if (timeLeft() <= 0) {
        flushSync(expire);
        return;
      }
      lastActivityAt = Date.now();
      lastActivityRef.current = lastActivityAt;
    }

    const wake = () => {
      const left = timeLeft();
      if (left <= 0) expire();
      else timeout = setTimeout(wake, left);
    };

    for (const type of ACTIVITY_EVENTS) {
      window.addEventListener(type, onActivity, LISTENER_OPTIONS);
    }
    timeout = setTimeout(wake, Math.max(timeLeft(), 0));

    return stop;
  }, [enabled, idleMs, endsAt]);
}
