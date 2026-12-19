import { Tabs as RadixTabs } from 'radix-ui';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import { cn } from '../lib/cn';
import {
  isSpringSettled,
  stepCriticallyDampedSpring,
  type SpringState,
} from '../lib/spring';

export type TabsVariant = 'segmented' | 'underline';

type TabDirection = -1 | 0 | 1;

interface TabsContextValue {
  variant: TabsVariant;
  direction: TabDirection;
  setDirection: (direction: TabDirection) => void;
}

const TabsContext = createContext<TabsContextValue>({
  variant: 'segmented',
  direction: 0,
  setDirection: () => {},
});

const TabsListIndicatorContext = createContext(false);

const TAB_INDICATOR_SPRING = {
  response: 0.26,
  positionEpsilon: 0.2,
  velocityEpsilon: 0.5,
} as const;

const CONTENT_EASE = 'ease-[cubic-bezier(0.32,0.72,0,1)]';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export interface TabsProps extends ComponentProps<typeof RadixTabs.Root> {
  variant?: TabsVariant;
}

export function Tabs({ variant = 'segmented', className, ...props }: TabsProps) {
  const [direction, setDirection] = useState<TabDirection>(0);

  return (
    <TabsContext.Provider value={{ variant, direction, setDirection }}>
      <RadixTabs.Root className={cn('flex flex-col', className)} {...props} />
    </TabsContext.Provider>
  );
}

export interface TabsListProps extends ComponentProps<typeof RadixTabs.List> {
  variant?: TabsVariant;
}

export function TabsList({ variant, className, children, ...props }: TabsListProps) {
  const { variant: inheritedVariant, direction, setDirection } = useContext(TabsContext);
  const resolved = variant ?? inheritedVariant;
  const listRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const [indicatorReady, setIndicatorReady] = useState(false);

  const springRef = useRef<{
    x: SpringState;
    w: SpringState;
    targetX: number;
    targetW: number;
    initialized: boolean;
    activeIndex: number;
    rafId: number | null;
    lastTime: number | null;
  }>({
    x: { value: 0, velocity: 0 },
    w: { value: 0, velocity: 0 },
    targetX: 0,
    targetW: 0,
    initialized: false,
    activeIndex: -1,
    rafId: null,
    lastTime: null,
  });

  useEffect(() => {
    const listEl = listRef.current;
    if (!listEl) return;

    function paint(x: number, width: number) {
      const indicator = indicatorRef.current;
      if (!indicator) return;
      indicator.style.transform = `translate3d(${x}px, 0, 0)`;
      indicator.style.width = `${width}px`;
    }

    function stopLoop() {
      const state = springRef.current;
      if (state.rafId !== null) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      state.lastTime = null;
    }

    function tick(now: number) {
      const state = springRef.current;
      const dt = state.lastTime === null ? 1 / 60 : (now - state.lastTime) / 1000;
      state.lastTime = now;

      state.x = stepCriticallyDampedSpring(state.x, state.targetX, dt, TAB_INDICATOR_SPRING);
      state.w = stepCriticallyDampedSpring(state.w, state.targetW, dt, TAB_INDICATOR_SPRING);
      paint(state.x.value, state.w.value);

      if (
        isSpringSettled(state.x, state.targetX, TAB_INDICATOR_SPRING) &&
        isSpringSettled(state.w, state.targetW, TAB_INDICATOR_SPRING)
      ) {
        state.x = { value: state.targetX, velocity: 0 };
        state.w = { value: state.targetW, velocity: 0 };
        paint(state.targetX, state.targetW);
        state.rafId = null;
        state.lastTime = null;
        return;
      }

      state.rafId = requestAnimationFrame(tick);
    }

    function sync(immediate: boolean) {
      if (!listEl) return;
      const tabs = [...listEl.querySelectorAll<HTMLElement>('[role="tab"]')];
      const nextIndex = tabs.findIndex((tab) => tab.getAttribute('data-state') === 'active');
      if (nextIndex === -1) return;

      const activeTab = tabs[nextIndex]!;
      const targetX = activeTab.offsetLeft;
      const targetW = activeTab.offsetWidth;
      if (targetW === 0) return;

      const state = springRef.current;
      if (state.activeIndex !== -1 && state.activeIndex !== nextIndex) {
        setDirection(nextIndex > state.activeIndex ? 1 : -1);
      }
      state.activeIndex = nextIndex;
      state.targetX = targetX;
      state.targetW = targetW;

      if (!state.initialized || immediate || prefersReducedMotion()) {
        stopLoop();
        state.x = { value: targetX, velocity: 0 };
        state.w = { value: targetW, velocity: 0 };
        state.initialized = true;
        paint(targetX, targetW);
        setIndicatorReady(true);
        return;
      }

      if (state.rafId === null) {
        state.lastTime = null;
        state.rafId = requestAnimationFrame(tick);
      }
    }

    sync(true);

    const mutationObserver = new MutationObserver(() => {
      sync(false);
    });
    mutationObserver.observe(listEl, {
      attributes: true,
      attributeFilter: ['data-state'],
      subtree: true,
      childList: true,
    });

    const resizeObserver =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            sync(true);
          })
        : null;
    resizeObserver?.observe(listEl);

    return () => {
      stopLoop();
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
    };
  }, [resolved, setDirection]);

  return (
    <TabsContext.Provider value={{ variant: resolved, direction, setDirection }}>
      <TabsListIndicatorContext.Provider value={indicatorReady}>
        <RadixTabs.List
          className={cn(
            'relative',
            resolved === 'segmented'
              ? 'inline-flex w-fit items-center gap-1 rounded-xl bg-muted p-1 text-muted-foreground'
              : 'inline-flex w-full items-center gap-1 border-b border-border text-muted-foreground',
            className,
          )}
          ref={listRef}
          {...props}
        >
          <span
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute left-0 will-change-transform',
              resolved === 'segmented'
                ? 'top-1 bottom-1 z-0 rounded-lg bg-card shadow-xs'
                : 'bottom-0 z-10 h-0.5 rounded-full bg-accent-text',
              !indicatorReady && 'opacity-0',
            )}
            data-testid="tabs-indicator"
            ref={indicatorRef}
          />
          {children}
        </RadixTabs.List>
      </TabsListIndicatorContext.Provider>
    </TabsContext.Provider>
  );
}

export type TabsTriggerProps = ComponentProps<typeof RadixTabs.Trigger>;

export function TabsTrigger({ className, ...props }: TabsTriggerProps) {
  const { variant } = useContext(TabsContext);
  const indicatorReady = useContext(TabsListIndicatorContext);

  return (
    <RadixTabs.Trigger
      className={cn(
        'relative z-10 inline-flex cursor-pointer items-center justify-center gap-2 text-sm font-medium transition-[color,background-color,border-color,box-shadow,transform] duration-100 active:scale-[0.97] motion-reduce:active:scale-100 hover:text-foreground disabled:pointer-events-none disabled:opacity-50',
        variant === 'segmented'
          ? cn(
              'rounded-lg px-3.5 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[state=active]:text-foreground',
              !indicatorReady && 'data-[state=active]:bg-card data-[state=active]:shadow-xs',
            )
          : cn(
              '-mb-px rounded-t-md border-b-2 border-transparent px-3.5 py-2.5 focus-visible:bg-muted/80 focus-visible:text-foreground focus-visible:outline-none data-[state=active]:text-foreground',
              !indicatorReady && 'data-[state=active]:border-accent-text',
            ),
        className,
      )}
      {...props}
    />
  );
}

export type TabsContentProps = ComponentProps<typeof RadixTabs.Content>;

export function TabsContent({ className, ...props }: TabsContentProps) {
  const { direction } = useContext(TabsContext);

  return (
    <RadixTabs.Content
      className={cn(
        'mt-4 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/25',
        direction !== 0 && [
          'transition-[opacity,translate] duration-[220ms] motion-reduce:duration-150',
          CONTENT_EASE,
          'starting:opacity-40 motion-reduce:starting:translate-x-0',
          direction > 0 ? 'starting:translate-x-2.5' : 'starting:-translate-x-2.5',
        ],
        className,
      )}
      {...props}
    />
  );
}
