import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { cn } from '../lib/cn';
import { readStoryGesture } from '../lib/story-gesture.pure';
import { prefersReducedMotion } from '../lib/view-transitions';

const DEFAULT_CARD_DURATION_MS = 8000;
const CONTROLS_SELECTOR = '[data-story-controls]';
const INTERACTIVE_SELECTOR = 'a, button, input, select, textarea, [data-story-interactive]';

export interface StoryDeckCard {
  id: string;
  label: string;
  content: ReactNode;
  className?: string;
}

export interface StoryDeckLabels {
  previous: string;
  next: string;
  pause: string;
  resume: string;
  close: string;
  card: (label: string, position: number, total: number) => string;
}

export interface StoryDeckProps {
  label: string;
  cards: readonly StoryDeckCard[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  labels: StoryDeckLabels;
  cardDurationMs?: number;
  defaultPaused?: boolean;
  className?: string;
}

function subscribeToReducedMotion(onChange: () => void) {
  if (typeof matchMedia === 'undefined') return () => {};
  const query = matchMedia('(prefers-reduced-motion: reduce)');
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function useKeyDownInside(ref: RefObject<HTMLElement | null>, onKeyDown: (event: KeyboardEvent) => void) {
  useEffect(() => {
    const element = ref.current;
    element?.addEventListener('keydown', onKeyDown);
    return () => element?.removeEventListener('keydown', onKeyDown);
  });
}

function DeckButton({ className, ...props }: ComponentProps<'button'>) {
  return (
    <button
      className={cn(
        'pointer-events-auto inline-flex size-11 cursor-pointer items-center justify-center rounded-full bg-current/12 transition-transform duration-100 active:scale-90 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-current aria-disabled:cursor-default aria-disabled:opacity-35 aria-disabled:active:scale-100 motion-reduce:active:scale-100',
        className,
      )}
      type="button"
      {...props}
    />
  );
}

export function StoryDeck({
  label,
  cards,
  index,
  onIndexChange,
  onClose,
  labels,
  cardDurationMs = DEFAULT_CARD_DURATION_MS,
  defaultPaused = false,
  className,
}: StoryDeckProps) {
  const reducedMotion = useSyncExternalStore(subscribeToReducedMotion, prefersReducedMotion, () => false);
  const [paused, setPaused] = useState(defaultPaused);
  const [held, setHeld] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const focusOpenedCard = useRef(false);
  const press = useRef<{ x: number; y: number; time: number } | null>(null);

  const current = cards[index];
  const [shown, setShown] = useState({ id: current?.id, index });
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const [direction, setDirection] = useState<'next' | 'previous'>('next');
  if (shown.id !== current?.id) {
    setLeavingId(reducedMotion ? null : (shown.id ?? null));
    setDirection(index < shown.index ? 'previous' : 'next');
    setShown({ id: current?.id, index });
    setInteracting(false);
  }

  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (!focusOpenedCard.current) return;
    focusOpenedCard.current = false;
    cardRef.current?.focus({ preventScroll: true });
  }, [current?.id]);

  const stopped = paused || interacting;
  const isFirst = index === 0;
  const isLast = index === cards.length - 1;
  const isAlone = cards.length === 1;

  function open(nextIndex: number) {
    if (nextIndex < 0 || nextIndex >= cards.length) return;
    focusOpenedCard.current = true;
    onIndexChange(nextIndex);
  }

  function moveOnByItself() {
    if (cardRef.current?.contains(document.activeElement)) {
      rootRef.current?.focus({ preventScroll: true });
    }
    onIndexChange(index + 1);
  }

  function togglePaused() {
    setPaused(!stopped);
    setInteracting(false);
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (event.key === 'Escape') onClose();
    else if (target?.closest('input, select, textarea')) return;
    else if (event.key === 'ArrowRight') open(index + 1);
    else if (event.key === 'ArrowLeft') open(index - 1);
    else if (event.key === ' ' && !target?.closest('a, button')) togglePaused();
    else return;
    event.preventDefault();
  }

  function handlePointerDown(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(CONTROLS_SELECTOR)) return;
    if (target?.closest(INTERACTIVE_SELECTOR)) {
      setInteracting(true);
      return;
    }
    press.current = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    event.currentTarget.setPointerCapture(event.pointerId);
    setHeld(true);
  }

  function releasePress() {
    press.current = null;
    setHeld(false);
  }

  function handlePointerUp(event: PointerEvent<HTMLElement>) {
    const start = press.current;
    if (!start) return;
    releasePress();
    const bounds = event.currentTarget.getBoundingClientRect();
    const gesture = readStoryGesture({
      deltaX: event.clientX - start.x,
      deltaY: event.clientY - start.y,
      durationMs: event.timeStamp - start.time,
      startRatio: (start.x - bounds.left) / bounds.width,
    });
    if (gesture === 'next') open(index + 1);
    if (gesture === 'previous') open(index - 1);
  }

  useKeyDownInside(rootRef, handleKeyDown);

  if (!current) return null;

  const leaving = cards.find((card) => card.id === leavingId && card.id !== current.id);
  const layers = leaving ? [leaving, current] : [current];

  return (
    <div
      aria-label={label}
      className={cn(
        'relative isolate size-full touch-pan-y overflow-hidden outline-none select-none [-webkit-touch-callout:none]',
        current.className,
        className,
      )}
      data-sudosos-story-deck=""
      onPointerCancel={releasePress}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      ref={rootRef}
      role="group"
      tabIndex={-1}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col items-end gap-2 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]"
        data-story-controls=""
      >
        <div aria-hidden="true" className={cn('flex w-full gap-1', isAlone && 'invisible')}>
          {cards.map((card, position) => (
            <span className="h-1 flex-1 overflow-hidden rounded-full bg-current/25" key={card.id}>
              {position === index && !isLast && !reducedMotion ? (
                <span
                  className="sudosos-story-progress block h-full origin-left rounded-full bg-current"
                  data-testid="story-progress"
                  key={`${card.id}-running`}
                  onAnimationEnd={moveOnByItself}
                  style={{
                    animationDuration: `${cardDurationMs}ms`,
                    animationPlayState: stopped || held ? 'paused' : 'running',
                  }}
                />
              ) : (
                <span className={cn('block h-full rounded-full', position <= index && 'bg-current')} />
              )}
            </span>
          ))}
        </div>
        <DeckButton aria-label={labels.close} onClick={onClose}>
          <X aria-hidden="true" className="size-6" strokeWidth={2.75} />
        </DeckButton>
      </div>

      {layers.map((card) => {
        const isCurrent = card.id === current.id;
        return (
          <section
            aria-hidden={isCurrent ? undefined : true}
            aria-label={labels.card(card.label, cards.indexOf(card) + 1, cards.length)}
            className={cn(
              'absolute inset-0 [container-type:size] touch-pan-y overflow-x-hidden overflow-y-auto pt-[calc(max(0.75rem,env(safe-area-inset-top))+3.75rem)] pb-[calc(max(1rem,env(safe-area-inset-bottom))+3.75rem)] focus-visible:outline-3 focus-visible:-outline-offset-6 focus-visible:outline-current',
              isCurrent ? 'z-10' : 'sudosos-story-leave z-0',
              isCurrent && leaving && 'sudosos-story-enter',
              card.className,
            )}
            data-direction={direction}
            inert={!isCurrent}
            key={card.id}
            onAnimationEnd={(event) => {
              if (event.target === event.currentTarget && isCurrent) setLeavingId(null);
            }}
            onFocus={(event) => {
              if (event.target !== event.currentTarget) setInteracting(true);
            }}
            ref={isCurrent ? cardRef : undefined}
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a tall card scrolls, so the keyboard must be able to reach it
            tabIndex={isCurrent ? 0 : -1}
          >
            {card.content}
          </section>
        );
      })}

      <div
        className={cn(
          'pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-between px-4 pb-[max(1rem,env(safe-area-inset-bottom))]',
          isAlone && 'hidden',
        )}
        data-story-controls=""
      >
        <DeckButton aria-disabled={isFirst} aria-label={labels.previous} onClick={() => open(index - 1)}>
          <ChevronLeft aria-hidden="true" className="size-6" strokeWidth={2.75} />
        </DeckButton>
        {reducedMotion || isLast ? null : (
          <DeckButton
            aria-label={stopped ? labels.resume : labels.pause}
            onClick={togglePaused}
          >
            {stopped ? (
              <Play aria-hidden="true" className="size-5 fill-current" />
            ) : (
              <Pause aria-hidden="true" className="size-5 fill-current" />
            )}
          </DeckButton>
        )}
        <DeckButton aria-disabled={isLast} aria-label={labels.next} onClick={() => open(index + 1)}>
          <ChevronRight aria-hidden="true" className="size-6" strokeWidth={2.75} />
        </DeckButton>
      </div>
    </div>
  );
}
