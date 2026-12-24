import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { prefersReducedMotion } from './view-transitions';

const FLIGHT_MS = 500;
const FALLBACK_SIZE = 56;
const TARGET_THUMBNAIL_MAX = 72;
const TARGET_THUMBNAIL_FALLBACK = 40;
const TARGET_ICON_OFFSET_X = 24;
const TARGET_ICON_OFFSET_Y = 34;

const STRIPPED_CLONE_ATTRIBUTES = [
  'id',
  'tabindex',
  'data-testid',
  'aria-label',
  'aria-pressed',
  'aria-disabled',
  'disabled',
  'role',
] as const;

export type FlightTarget = Element | (() => Element | null);

interface ActiveFlight {
  id: number;
  clone: HTMLDivElement;
  fromX: number;
  fromY: number;
  width: number;
  height: number;
  to: FlightTarget;
}

function stripCloneAttributes(element: Element) {
  for (const attribute of STRIPPED_CLONE_ATTRIBUTES) {
    element.removeAttribute(attribute);
  }
}

function sanitizeClone(root: HTMLElement): HTMLElement {
  stripCloneAttributes(root);
  for (const descendant of root.querySelectorAll('*')) {
    stripCloneAttributes(descendant);
  }
  root.setAttribute('aria-hidden', 'true');
  root.style.pointerEvents = 'none';
  root.style.userSelect = 'none';
  root.style.margin = '0';
  root.style.width = '100%';
  root.style.height = '100%';
  root.style.transform = 'none';
  return root;
}

function createCardClone(source: Element): HTMLDivElement {
  const cloned = source.cloneNode(true) as Element;
  const doc = source.ownerDocument ?? document;
  const wrapper = doc.createElement('div');
  const className = source.getAttribute('class');
  if (className) wrapper.className = className;
  const inlineStyle = source.getAttribute('style');
  if (inlineStyle) wrapper.setAttribute('style', inlineStyle);
  while (cloned.firstChild) {
    wrapper.append(cloned.firstChild);
  }
  sanitizeClone(wrapper);
  return wrapper;
}

function FlyingItem({ flight }: { flight: ActiveFlight }) {
  const { clone, fromX, fromY, width, height, to } = flight;
  const startedRef = useRef(false);

  const start = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element || startedRef.current) return;
      startedRef.current = true;
      element.replaceChildren(clone);
      const targetEl = typeof to === 'function' ? to() : to;
      if (typeof element.animate !== 'function') return;

      let toX = fromX;
      let toY = fromY;
      let toRect: DOMRect | null = null;
      if (targetEl) {
        toRect = targetEl.getBoundingClientRect();
        if (
          toRect.width > 0 &&
          toRect.width <= TARGET_THUMBNAIL_MAX &&
          toRect.height > 0 &&
          toRect.height <= TARGET_THUMBNAIL_MAX
        ) {
          toX = toRect.left + toRect.width / 2;
          toY = toRect.top + toRect.height / 2;
        } else {
          toX =
            toRect.left + Math.min(TARGET_ICON_OFFSET_X, toRect.width / 2 || TARGET_ICON_OFFSET_X);
          toY =
            toRect.top + Math.min(TARGET_ICON_OFFSET_Y, toRect.height / 2 || TARGET_ICON_OFFSET_Y);
        }
      }

      const dx = toX - fromX;
      const dy = toY - fromY;
      const arcLift = Math.min(54, Math.max(22, Math.abs(dx) * 0.09));
      const targetThumbWidth =
        toRect && toRect.width > 0 && toRect.width <= TARGET_THUMBNAIL_MAX
          ? toRect.width
          : TARGET_THUMBNAIL_FALLBACK;
      const endScale = Math.max(
        0.22,
        Math.min(0.42, targetThumbWidth / Math.max(width, height)),
      );

      element.animate(
        [
          {
            offset: 0,
            transform: 'translate(-50%, -50%) scale(1)',
            opacity: 1,
          },
          {
            offset: 0.35,
            transform: `translate(calc(-50% + ${dx * 0.38}px), calc(-50% + ${dy * 0.32 - arcLift}px)) scale(0.8)`,
            opacity: 0.92,
          },
          {
            offset: 0.72,
            transform: `translate(calc(-50% + ${dx * 0.78}px), calc(-50% + ${dy * 0.76 - arcLift * 0.35}px)) scale(0.52)`,
            opacity: 0.56,
          },
          {
            offset: 1,
            transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(${endScale})`,
            opacity: 0,
          },
        ],
        { duration: FLIGHT_MS, easing: 'cubic-bezier(0.25, 0.46, 0.35, 1)', fill: 'forwards' },
      );
    },
    [clone, fromX, fromY, width, height, to],
  );

  return (
    <div
      className="fixed overflow-hidden rounded-xl shadow-lg"
      data-testid="flight-item"
      ref={start}
      style={{
        left: fromX,
        top: fromY,
        width,
        height,
        transform: 'translate(-50%, -50%)',
      }}
    />
  );
}

export function useFlight(): {
  layer: ReactNode;
  fly: (from: Element, to: FlightTarget, image?: string | null) => void;
} {
  const [flights, setFlights] = useState<ActiveFlight[]>([]);
  const nextIdRef = useRef(0);
  const timersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const fly = useCallback((from: Element, to: FlightTarget) => {
    if (prefersReducedMotion()) return;
    const fromRect = from.getBoundingClientRect();
    const width = fromRect.width || FALLBACK_SIZE;
    const height = fromRect.height || FALLBACK_SIZE;
    const id = nextIdRef.current + 1;
    nextIdRef.current = id;
    const flight: ActiveFlight = {
      id,
      clone: createCardClone(from),
      fromX: fromRect.left + fromRect.width / 2,
      fromY: fromRect.top + fromRect.height / 2,
      width,
      height,
      to,
    };
    setFlights((current) => [...current, flight]);
    const timer = window.setTimeout(() => {
      timersRef.current.delete(timer);
      setFlights((current) => current.filter((each) => each.id !== id));
    }, FLIGHT_MS);
    timersRef.current.add(timer);
  }, []);

  const layer = (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
      data-testid="flight-layer"
    >
      {flights.map((flight) => (
        <FlyingItem flight={flight} key={flight.id} />
      ))}
    </div>
  );

  return { layer, fly };
}
