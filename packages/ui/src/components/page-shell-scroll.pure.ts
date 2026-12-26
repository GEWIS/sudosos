export type PageShellChrome = 'both' | 'top' | 'bottom';

export interface PageShellScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  extraChromeHeight: number;
}

export interface PageShellScrollState {
  chrome: PageShellChrome;
  anchorScrollTop: number;
  lastScrollTop: number;
  lastClientHeight: number | null;
}

export const INITIAL_PAGE_SHELL_SCROLL_STATE: PageShellScrollState = {
  chrome: 'both',
  anchorScrollTop: 0,
  lastScrollTop: 0,
  lastClientHeight: null,
};

const DEFAULT_THRESHOLD_PX = 40;
const EDGE_EPSILON_PX = 2;
const TOP_REVEAL_ZONE_PX = 16;
const OVERFLOW_BUFFER_PX = 4;

export function nextPageShellScrollState(
  state: PageShellScrollState,
  metrics: PageShellScrollMetrics,
  threshold = DEFAULT_THRESHOLD_PX,
): PageShellScrollState {
  const maxScroll = Math.max(0, metrics.scrollHeight - metrics.clientHeight);
  const clamped = Math.min(Math.max(0, metrics.scrollTop), maxScroll);

  if (maxScroll <= 1) {
    return {
      chrome: 'both',
      anchorScrollTop: 0,
      lastScrollTop: 0,
      lastClientHeight: metrics.clientHeight,
    };
  }

  const clampedByGrowth =
    state.lastClientHeight !== null &&
    metrics.clientHeight > state.lastClientHeight &&
    clamped < state.lastScrollTop &&
    clamped >= maxScroll - EDGE_EPSILON_PX;

  if (clampedByGrowth) {
    return {
      chrome: state.chrome,
      anchorScrollTop: clamped,
      lastScrollTop: clamped,
      lastClientHeight: metrics.clientHeight,
    };
  }

  if (state.chrome === 'both' && maxScroll <= metrics.extraChromeHeight + OVERFLOW_BUFFER_PX) {
    return {
      chrome: 'both',
      anchorScrollTop: clamped,
      lastScrollTop: clamped,
      lastClientHeight: metrics.clientHeight,
    };
  }

  const stepDelta = clamped - state.lastScrollTop;
  if (stepDelta === 0) {
    return {
      ...state,
      lastClientHeight: metrics.clientHeight,
    };
  }

  const previousTravel = state.lastScrollTop - state.anchorScrollTop;
  const reversed =
    (stepDelta > 0 && previousTravel < 0) || (stepDelta < 0 && previousTravel > 0);
  const anchor = reversed ? state.lastScrollTop : state.anchorScrollTop;
  const travel = clamped - anchor;

  let chrome = state.chrome;
  let nextAnchor = anchor;

  if (clamped <= TOP_REVEAL_ZONE_PX && stepDelta < 0) {
    chrome = state.chrome === 'both' ? 'both' : 'top';
    nextAnchor = clamped;
  } else if (clamped >= maxScroll - EDGE_EPSILON_PX && stepDelta > 0) {
    chrome = 'bottom';
    nextAnchor = clamped;
  } else if (travel >= threshold) {
    chrome = 'bottom';
    nextAnchor = clamped;
  } else if (travel <= -threshold) {
    chrome = 'top';
    nextAnchor = clamped;
  }

  return {
    chrome,
    anchorScrollTop: nextAnchor,
    lastScrollTop: clamped,
    lastClientHeight: metrics.clientHeight,
  };
}
