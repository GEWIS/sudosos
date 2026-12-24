import {
  useCallback,
  useLayoutEffect,
  useRef,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { cn } from '../lib/cn';
import {
  isSpringSettled,
  stepCriticallyDampedSpring,
  type SpringState,
} from '../lib/spring';
import { prefersReducedMotion } from '../lib/view-transitions';

const PILL_SPRING = {
  response: 0.26,
  positionEpsilon: 0.2,
  velocityEpsilon: 0.5,
} as const;

function findActivePillTarget(trackEl: HTMLElement, activeKey: string): HTMLElement | null {
  const items = trackEl.querySelectorAll<HTMLElement>('[data-pill-key]');
  for (const item of items) {
    if (item.dataset.pillKey === activeKey) return item;
  }
  return null;
}

export interface SlidingPillTrackProps extends HTMLAttributes<HTMLDivElement> {
  activeKey: string;
  pillClassName?: string;
  children: ReactNode;
}

export function SlidingPillTrack({
  activeKey,
  pillClassName,
  className,
  children,
  ...props
}: SlidingPillTrackProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const activeKeyRef = useRef(activeKey);

  const springRef = useRef<{
    x: SpringState;
    w: SpringState;
    targetX: number;
    targetW: number;
    initialized: boolean;
    rafId: number | null;
    lastTime: number | null;
  }>({
    x: { value: 0, velocity: 0 },
    w: { value: 0, velocity: 0 },
    targetX: 0,
    targetW: 0,
    initialized: false,
    rafId: null,
    lastTime: null,
  });

  const paint = useCallback((x: number, width: number) => {
    const pill = pillRef.current;
    if (!pill) return;
    pill.style.opacity = '';
    pill.style.transform = `translate3d(${x}px, 0, 0)`;
    pill.style.width = `${width}px`;
  }, []);

  const hide = useCallback(() => {
    const pill = pillRef.current;
    if (!pill) return;
    pill.style.opacity = '0';
  }, []);

  const stopLoop = useCallback(() => {
    const state = springRef.current;
    if (state.rafId !== null) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    state.lastTime = null;
  }, []);

  const sync = useCallback(
    (immediate: boolean) => {
      const trackEl = trackRef.current;
      if (!trackEl) return;

      const activeEl = findActivePillTarget(trackEl, activeKeyRef.current);
      if (!activeEl) {
        stopLoop();
        springRef.current.initialized = false;
        hide();
        return;
      }

      const targetX = activeEl.offsetLeft;
      const targetW = activeEl.offsetWidth;
      if (targetW === 0) {
        stopLoop();
        springRef.current.initialized = false;
        hide();
        return;
      }

      const state = springRef.current;
      state.targetX = targetX;
      state.targetW = targetW;

      if (!state.initialized || immediate || prefersReducedMotion()) {
        stopLoop();
        state.x = { value: targetX, velocity: 0 };
        state.w = { value: targetW, velocity: 0 };
        state.initialized = true;
        paint(targetX, targetW);
        return;
      }

      if (
        isSpringSettled(state.x, targetX, PILL_SPRING) &&
        isSpringSettled(state.w, targetW, PILL_SPRING)
      ) {
        stopLoop();
        state.x = { value: targetX, velocity: 0 };
        state.w = { value: targetW, velocity: 0 };
        paint(targetX, targetW);
        return;
      }

      if (state.rafId === null) {
        state.lastTime = null;
        const tick = (now: number) => {
          const current = springRef.current;
          const dt = current.lastTime === null ? 1 / 60 : (now - current.lastTime) / 1000;
          current.lastTime = now;

          current.x = stepCriticallyDampedSpring(current.x, current.targetX, dt, PILL_SPRING);
          current.w = stepCriticallyDampedSpring(current.w, current.targetW, dt, PILL_SPRING);
          paint(current.x.value, current.w.value);

          if (
            isSpringSettled(current.x, current.targetX, PILL_SPRING) &&
            isSpringSettled(current.w, current.targetW, PILL_SPRING)
          ) {
            current.x = { value: current.targetX, velocity: 0 };
            current.w = { value: current.targetW, velocity: 0 };
            paint(current.targetX, current.targetW);
            current.rafId = null;
            current.lastTime = null;
            return;
          }

          current.rafId = requestAnimationFrame(tick);
        };
        state.rafId = requestAnimationFrame(tick);
      }
    },
    [hide, paint, stopLoop],
  );

  useLayoutEffect(() => {
    activeKeyRef.current = activeKey;
    sync(false);
  }, [activeKey, children, sync]);

  useLayoutEffect(() => {
    const trackEl = trackRef.current;
    if (!trackEl) return;

    const handleResize = () => {
      sync(true);
    };

    const resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(handleResize) : null;
    resizeObserver?.observe(trackEl);
    window.addEventListener('resize', handleResize);

    return () => {
      stopLoop();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [stopLoop, sync]);

  return (
    <div className={cn('relative inline-flex items-center', className)} ref={trackRef} {...props}>
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-1 bottom-1 left-0 rounded-lg will-change-[transform,width]',
          pillClassName,
        )}
        data-testid="sliding-pill"
        ref={pillRef}
      />
      {children}
    </div>
  );
}
