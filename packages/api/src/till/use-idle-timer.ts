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

interface Moment {
  wall: number;
  monotonic: number;
}

function currentMoment(): Moment {
  return { wall: Date.now(), monotonic: performance.now() };
}

export function useIdleTimer({
  enabled,
  idleMs = TILL_IDLE_MS,
  endsAt,
  visit,
  onIdle,
}: {
  enabled: boolean;
  idleMs?: number;
  endsAt?: number;
  visit?: string;
  onIdle: () => void;
}): void {
  const onIdleRef = useRef(onIdle);
  const visitRef = useRef<{ id?: string; start: Moment; lastActivity: Moment } | null>(null);

  useLayoutEffect(() => {
    onIdleRef.current = onIdle;
  });

  useEffect(() => {
    if (!enabled) {
      visitRef.current = null;
      return;
    }
    if (visitRef.current === null || visitRef.current.id !== visit) {
      const start = currentMoment();
      visitRef.current = { id: visit, start, lastActivity: start };
    }
    const current = visitRef.current;
    const lifetimeMs = endsAt === undefined ? undefined : endsAt - current.start.wall;
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const timeLeftOn = (clock: keyof Moment, now: Moment) =>
      idleDeadline({
        lastActivityAt: current.lastActivity[clock],
        idleMs,
        endsAt: lifetimeMs === undefined ? undefined : current.start[clock] + lifetimeMs,
      }) - now[clock];

    const timeLeft = () => {
      const now = currentMoment();
      return Math.min(timeLeftOn('wall', now), timeLeftOn('monotonic', now));
    };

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
      current.lastActivity = currentMoment();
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
  }, [enabled, idleMs, endsAt, visit]);
}
