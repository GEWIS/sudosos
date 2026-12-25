import { Tabs as RadixTabs } from 'radix-ui';
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type Ref,
  type RefObject,
} from 'react';
import { cn } from '../lib/cn';
import {
  isSpringSettled,
  stepCriticallyDampedSpring,
  type SpringState,
} from '../lib/spring';
import { isViewTransitionActive, prefersReducedMotion } from '../lib/view-transitions';

export type TabsVariant = 'segmented' | 'underline';

type TabDirection = -1 | 0 | 1;

interface TabsContextValue {
  variant: TabsVariant;
  activeValue: string | undefined;
  listRef: RefObject<HTMLDivElement | null>;
  consumePanelDirection: (value: string) => TabDirection;
}

const DEFAULT_LIST_REF: RefObject<HTMLDivElement | null> = { current: null };

const TabsContext = createContext<TabsContextValue>({
  variant: 'segmented',
  activeValue: undefined,
  listRef: DEFAULT_LIST_REF,
  consumePanelDirection: () => 0,
});

const TabsListIndicatorContext = createContext(false);

const TAB_INDICATOR_SPRING = {
  response: 0.26,
  positionEpsilon: 0.2,
  velocityEpsilon: 0.5,
} as const;

const FALLBACK_PANEL_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const FALLBACK_PANEL_OFFSET_PX = 16;

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(value);
  } else {
    ref.current = value;
  }
}

function getTabDirectionFromList(
  listEl: HTMLElement | null,
  fromValue: string | undefined,
  toValue: string | undefined,
): TabDirection {
  if (!listEl || !fromValue || !toValue || fromValue === toValue) return 0;
  const triggers = [...listEl.querySelectorAll<HTMLElement>('[role="tab"][data-tab-value]')];
  const fromIndex = triggers.findIndex((trigger) => trigger.dataset.tabValue === fromValue);
  const toIndex = triggers.findIndex((trigger) => trigger.dataset.tabValue === toValue);
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return 0;
  return toIndex > fromIndex ? 1 : -1;
}

export interface TabsProps extends ComponentProps<typeof RadixTabs.Root> {
  variant?: TabsVariant;
}

export function Tabs({
  variant = 'segmented',
  className,
  value,
  defaultValue,
  onValueChange,
  ...props
}: TabsProps) {
  const [uncontrolledValue, setUncontrolledValue] = useState<string | undefined>(defaultValue);
  const activeValue = value !== undefined ? value : uncontrolledValue;
  const listRef = useRef<HTMLDivElement | null>(null);
  const previousValueRef = useRef<string | undefined>(activeValue);

  const consumePanelDirection = useCallback((panelValue: string): TabDirection => {
    const previous = previousValueRef.current;
    if (previous === undefined) {
      previousValueRef.current = panelValue;
      return 0;
    }
    if (previous === panelValue) return 0;
    const direction = getTabDirectionFromList(listRef.current, previous, panelValue);
    previousValueRef.current = panelValue;
    return direction;
  }, []);

  const handleValueChange = useCallback(
    (nextValue: string) => {
      if (value === undefined) setUncontrolledValue(nextValue);
      onValueChange?.(nextValue);
    },
    [onValueChange, value],
  );

  return (
    <TabsContext.Provider value={{ variant, activeValue, listRef, consumePanelDirection }}>
      <RadixTabs.Root
        className={cn('flex flex-col', className)}
        data-sudosos-tabs=""
        defaultValue={defaultValue}
        onValueChange={handleValueChange}
        value={value}
        {...props}
      />
    </TabsContext.Provider>
  );
}

export interface TabsListProps extends ComponentProps<typeof RadixTabs.List> {
  variant?: TabsVariant;
}

export function TabsList({ variant, className, children, ref, ...props }: TabsListProps) {
  const {
    variant: inheritedVariant,
    activeValue,
    listRef,
    consumePanelDirection,
  } = useContext(TabsContext);
  const resolved = variant ?? inheritedVariant;
  const localListRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const [indicatorReady, setIndicatorReady] = useState(false);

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

  const setListNode = useCallback(
    (node: HTMLDivElement | null) => {
      localListRef.current = node;
      listRef.current = node;
      assignRef(ref, node);
    },
    [listRef, ref],
  );

  useLayoutEffect(() => {
    const listEl = localListRef.current;
    if (!listEl) return;

    function paint(x: number, width: number) {
      const indicator = indicatorRef.current;
      if (!indicator) return;
      indicator.style.transform = `translate3d(${x}px, 0, 0)`;
      indicator.style.width = `${width}px`;
    }

    function setAnimating(animating: boolean) {
      const indicator = indicatorRef.current;
      if (!indicator) return;
      if (animating) indicator.dataset.animating = 'true';
      else delete indicator.dataset.animating;
    }

    function stopLoop() {
      const state = springRef.current;
      if (state.rafId !== null) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      state.lastTime = null;
      setAnimating(false);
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
        setAnimating(false);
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
        setAnimating(true);
        state.rafId = requestAnimationFrame(tick);
      }
    }

    sync(true);

    const resizeObserver =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            sync(true);
          })
        : null;
    resizeObserver?.observe(listEl);

    const observedTabs = new WeakSet<Element>();
    function observeTabs() {
      if (!listEl || !resizeObserver) return;
      for (const tab of listEl.querySelectorAll('[role="tab"]')) {
        if (observedTabs.has(tab)) continue;
        observedTabs.add(tab);
        resizeObserver.observe(tab, { box: 'border-box' });
      }
    }
    observeTabs();

    const mutationObserver = new MutationObserver(() => {
      observeTabs();
      sync(false);
    });
    mutationObserver.observe(listEl, {
      attributes: true,
      attributeFilter: ['data-state'],
      subtree: true,
      childList: true,
    });

    return () => {
      stopLoop();
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
    };
  }, [resolved]);

  return (
    <TabsContext.Provider value={{ variant: resolved, activeValue, listRef, consumePanelDirection }}>
      <TabsListIndicatorContext.Provider value={indicatorReady}>
        <RadixTabs.List
          className={cn(
            'relative',
            resolved === 'segmented'
              ? 'inline-flex w-fit items-center gap-1 rounded-xl bg-muted p-1 text-muted-foreground'
              : 'inline-flex w-full items-center gap-1 border-b border-border text-muted-foreground',
            className,
          )}
          ref={setListNode}
          {...props}
        >
          <span
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute left-0 will-change-transform',
              resolved === 'segmented'
                ? 'top-1 bottom-1 z-0 rounded-lg bg-card shadow-xs'
                : 'bottom-0 z-10 h-0.5 rounded-full bg-foreground',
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

export function TabsTrigger({ className, value, ...props }: TabsTriggerProps) {
  const { variant } = useContext(TabsContext);
  const indicatorReady = useContext(TabsListIndicatorContext);

  return (
    <RadixTabs.Trigger
      className={cn(
        'relative inline-flex cursor-pointer items-center justify-center gap-2 text-sm font-medium transition-[color,background-color,border-color,box-shadow,transform] duration-100 active:scale-[0.97] motion-reduce:active:scale-100 hover:text-foreground disabled:pointer-events-none disabled:opacity-50',
        variant === 'segmented'
          ? cn(
              'z-10 rounded-lg px-3.5 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[state=active]:text-foreground',
              !indicatorReady && 'data-[state=active]:bg-card data-[state=active]:shadow-xs',
            )
          : cn(
              '-mb-px rounded-t-md border-b-2 border-transparent px-3.5 py-2.5 focus-visible:bg-muted/80 focus-visible:text-foreground focus-visible:outline-none data-[state=active]:text-foreground',
              !indicatorReady && 'data-[state=active]:border-foreground',
            ),
        className,
      )}
      data-tab-value={value}
      value={value}
      {...props}
    />
  );
}

export type TabsContentProps = ComponentProps<typeof RadixTabs.Content>;

export function TabsContent({ className, value, ref, ...props }: TabsContentProps) {
  const { activeValue, consumePanelDirection } = useContext(TabsContext);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const setPanelNode = useCallback(
    (node: HTMLDivElement | null) => {
      panelRef.current = node;
      assignRef(ref, node);
    },
    [ref],
  );

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel || panel.getAttribute('data-state') !== 'active') return;
    const direction = consumePanelDirection(value);
    if (
      direction === 0 ||
      prefersReducedMotion() ||
      isViewTransitionActive() ||
      typeof panel.animate !== 'function'
    ) {
      return;
    }

    const animation = panel.animate(
      [
        { transform: `translate3d(${direction * FALLBACK_PANEL_OFFSET_PX}px, 0, 0)` },
        { transform: 'translate3d(0, 0, 0)' },
      ],
      {
        duration: 220,
        easing: FALLBACK_PANEL_EASE,
      },
    );
    void animation.finished?.catch(() => {});
    return () => {
      animation.cancel();
    };
  }, [activeValue, consumePanelDirection, value]);

  return (
    <RadixTabs.Content
      className={cn(
        'mt-4 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/25',
        className,
      )}
      data-sudosos-tab-panel=""
      ref={setPanelNode}
      value={value}
      {...props}
    />
  );
}
