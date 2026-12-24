import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { prefersReducedMotion } from './view-transitions';

const FLIGHT_MS = 280;
const FALLBACK_SIZE = 56;
const TARGET_ICON_OFFSET_X = 24;
const TARGET_ICON_OFFSET_Y = 34;

interface ActiveFlight {
  id: number;
  image: string | null;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  size: number;
}

function FlyingItem({ flight }: { flight: ActiveFlight }) {
  const { image, fromX, fromY, toX, toY, size } = flight;
  const start = (element: HTMLDivElement | null) => {
    if (!element || typeof element.animate !== 'function') return;
    element.animate(
      [
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
        {
          transform: `translate(calc(-50% + ${toX - fromX}px), calc(-50% + ${toY - fromY}px)) scale(0.55)`,
          opacity: 0.75,
        },
      ],
      { duration: FLIGHT_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
  };
  return (
    <div
      className="fixed overflow-hidden rounded-lg"
      data-testid="flight-item"
      ref={start}
      style={{
        left: fromX,
        top: fromY,
        width: size,
        height: size,
        transform: 'translate(-50%, -50%)',
      }}
    >
      {image ? (
        <img alt="" className="size-full object-contain" src={image} />
      ) : (
        <div className="size-full rounded-lg border border-primary/30 bg-primary/15" />
      )}
    </div>
  );
}

export function useFlight(): {
  layer: ReactNode;
  fly: (from: Element, to: Element, image: string | null) => void;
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

  const fly = useCallback((from: Element, to: Element, image: string | null) => {
    if (prefersReducedMotion()) return;
    const fromRect = from.getBoundingClientRect();
    const toRect = to.getBoundingClientRect();
    const size = Math.max(
      FALLBACK_SIZE,
      Math.min(fromRect.width || FALLBACK_SIZE, fromRect.height || FALLBACK_SIZE, 96),
    );
    const id = nextIdRef.current + 1;
    nextIdRef.current = id;
    const flight: ActiveFlight = {
      id,
      image,
      fromX: fromRect.left + fromRect.width / 2,
      fromY: fromRect.top + fromRect.height / 2,
      toX: toRect.left + Math.min(TARGET_ICON_OFFSET_X, toRect.width / 2 || TARGET_ICON_OFFSET_X),
      toY: toRect.top + Math.min(TARGET_ICON_OFFSET_Y, toRect.height / 2 || TARGET_ICON_OFFSET_Y),
      size,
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
