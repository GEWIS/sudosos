export type PageTransitionType = 'page-peer' | 'page-push' | 'page-pop';
export type TabTransitionType = 'tab-next' | 'tab-prev';
export type TillTransitionType = 'till-unlock' | 'till-lock';
export type ViewTransitionType = PageTransitionType | TabTransitionType | TillTransitionType;

export interface PageTransitionOptions {
  basepath?: string;
  rootIsParent?: boolean;
  excludePaths?: readonly string[];
}

export interface RouterViewTransitionOptions extends PageTransitionOptions {
  tabSearchParam?: string;
}

export interface RouterLocationSnapshot {
  pathname: string;
  search?: Record<string, unknown>;
}

export interface RouterLocationChangeInfo {
  fromLocation?: RouterLocationSnapshot;
  toLocation: RouterLocationSnapshot;
  pathChanged: boolean;
}

interface DocumentWithActiveViewTransition extends Document {
  activeViewTransition?: ViewTransition | null;
}

const ACTIVE_TRANSITION_SELECTOR = ':active-view-transition';
const ACTIVE_TYPE_SUPPORT_SELECTOR = 'selector(:active-view-transition-type(a))';

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function supportsViewTransitionTypes(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (window.self !== window.top) return false;
  return (
    typeof document.startViewTransition === 'function' &&
    Boolean(window.CSS?.supports?.(ACTIVE_TYPE_SUPPORT_SELECTOR))
  );
}

export function isViewTransitionActive(): boolean {
  if (typeof document === 'undefined') return false;
  const active = (document as DocumentWithActiveViewTransition).activeViewTransition;
  if (active) return true;
  try {
    return document.documentElement.matches(ACTIVE_TRANSITION_SELECTOR);
  } catch {
    return false;
  }
}

export function normalizeTransitionPath(pathname: string, basepath?: string): string {
  const pathOnly = pathname.split(/[?#]/)[0] ?? '/';
  let normalized = pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
  if (basepath && basepath !== '/') {
    const cleanBase = basepath.replace(/\/+$/, '');
    if (normalized === cleanBase) {
      normalized = '/';
    } else if (normalized.startsWith(`${cleanBase}/`)) {
      normalized = normalized.slice(cleanBase.length);
    }
  }
  if (normalized.length > 1) {
    normalized = normalized.replace(/\/+$/, '');
  }
  return normalized || '/';
}

function isExcludedPath(path: string, excludePaths?: readonly string[]): boolean {
  if (!excludePaths || excludePaths.length === 0) return false;
  return excludePaths.some((excluded) => {
    const clean = normalizeTransitionPath(excluded);
    if (clean === '/') return path === '/';
    return path === clean || path.startsWith(`${clean}/`);
  });
}

export function classifyPageTransition(
  fromPathname: string,
  toPathname: string,
  options?: PageTransitionOptions,
): PageTransitionType | null {
  const from = normalizeTransitionPath(fromPathname, options?.basepath);
  const to = normalizeTransitionPath(toPathname, options?.basepath);

  if (from === to) return null;
  if (isExcludedPath(from, options?.excludePaths) || isExcludedPath(to, options?.excludePaths)) {
    return null;
  }

  if (from === '/') {
    return options?.rootIsParent ? 'page-push' : 'page-peer';
  }
  if (to === '/') {
    return options?.rootIsParent ? 'page-pop' : 'page-peer';
  }
  if (to.startsWith(`${from}/`)) return 'page-push';
  if (from.startsWith(`${to}/`)) return 'page-pop';
  return 'page-peer';
}

export function markTransitioningTabs(tabsEl: HTMLElement): void {
  if (typeof document === 'undefined') return;
  for (const el of document.querySelectorAll<HTMLElement>(
    '[data-sudosos-tabs][data-tabs-transitioning]',
  )) {
    if (el !== tabsEl) el.removeAttribute('data-tabs-transitioning');
  }
  tabsEl.setAttribute('data-tabs-transitioning', 'true');
}

function normalizeTabParam(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function resolveDomTabTransition(
  fromTab: unknown,
  toTab: unknown,
): TabTransitionType | null {
  if (typeof document === 'undefined') return null;

  const fromValue = normalizeTabParam(fromTab);
  const toValue = normalizeTabParam(toTab);
  if (fromValue === toValue) return null;

  const tabRoots = [...document.querySelectorAll<HTMLElement>('[data-sudosos-tabs]')];
  for (const tabsEl of tabRoots) {
    const triggers = [...tabsEl.querySelectorAll<HTMLElement>('[role="tab"][data-tab-value]')];
    if (triggers.length < 2) continue;

    const activeIndex = triggers.findIndex((trigger) => trigger.getAttribute('data-state') === 'active');
    const fromIndex =
      activeIndex !== -1
        ? activeIndex
        : fromValue
          ? triggers.findIndex((trigger) => trigger.dataset.tabValue === fromValue)
          : 0;
    const toIndex = toValue ? triggers.findIndex((trigger) => trigger.dataset.tabValue === toValue) : 0;

    if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) continue;

    markTransitioningTabs(tabsEl);
    return toIndex > fromIndex ? 'tab-next' : 'tab-prev';
  }

  return null;
}

export function silenceActiveViewTransition(): void {
  if (typeof document === 'undefined') return;
  const active = (document as DocumentWithActiveViewTransition).activeViewTransition;
  if (!active) return;
  void active.updateCallbackDone.catch(() => {});
  void active.ready.catch(() => {});
  void active.finished.catch(() => {});
}

export function createRouterViewTransitionOptions(options?: RouterViewTransitionOptions):
  | {
      types: (info: RouterLocationChangeInfo) => string[] | false;
    }
  | false {
  if (!supportsViewTransitionTypes()) return false;

  const tabParam = options?.tabSearchParam ?? 'tab';

  return {
    types(info) {
      if (!info.fromLocation) return false;

      if (!info.pathChanged) {
        const tabType = resolveDomTabTransition(
          info.fromLocation.search?.[tabParam],
          info.toLocation.search?.[tabParam],
        );
        if (!tabType) return false;
        silenceActiveViewTransition();
        return [tabType];
      }

      if (typeof document === 'undefined' || !document.querySelector('[data-sudosos-page-main]')) {
        return false;
      }

      const pageType = classifyPageTransition(
        info.fromLocation.pathname,
        info.toLocation.pathname,
        options,
      );
      if (!pageType) return false;
      silenceActiveViewTransition();
      return [pageType];
    },
  };
}
