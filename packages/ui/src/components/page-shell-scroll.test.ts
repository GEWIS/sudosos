import { describe, expect, it } from 'vitest';
import {
  INITIAL_PAGE_SHELL_SCROLL_STATE,
  nextPageShellScrollState,
  type PageShellScrollMetrics,
} from './page-shell-scroll.pure';

function metrics(overrides: Partial<PageShellScrollMetrics> = {}): PageShellScrollMetrics {
  return {
    scrollTop: 0,
    scrollHeight: 1600,
    clientHeight: 600,
    extraChromeHeight: 105,
    ...overrides,
  };
}

describe('nextPageShellScrollState', () => {
  it('keeps both bars visible when content is not scrollable', () => {
    const next = nextPageShellScrollState(
      { chrome: 'bottom', anchorScrollTop: 100, lastScrollTop: 100, lastClientHeight: 600 },
      metrics({ scrollTop: 0, scrollHeight: 600, clientHeight: 600 }),
    );
    expect(next.chrome).toBe('both');
  });

  it('keeps both bars visible when overflow is too small to survive collapsing chrome', () => {
    const next = nextPageShellScrollState(
      INITIAL_PAGE_SHELL_SCROLL_STATE,
      metrics({ scrollTop: 30, scrollHeight: 680, clientHeight: 600, extraChromeHeight: 105 }),
    );
    expect(next.chrome).toBe('both');
  });

  it('hides top and shows bottom when scrolling down past the threshold', () => {
    const small = nextPageShellScrollState(
      INITIAL_PAGE_SHELL_SCROLL_STATE,
      metrics({ scrollTop: 24 }),
    );
    expect(small.chrome).toBe('both');

    const down = nextPageShellScrollState(small, metrics({ scrollTop: 48 }));
    expect(down.chrome).toBe('bottom');
  });

  it('hides bottom and shows top when scrolling up past the threshold', () => {
    const down = nextPageShellScrollState(
      INITIAL_PAGE_SHELL_SCROLL_STATE,
      metrics({ scrollTop: 240 }),
    );
    expect(down.chrome).toBe('bottom');

    const smallUp = nextPageShellScrollState(down, metrics({ scrollTop: 216 }));
    expect(smallUp.chrome).toBe('bottom');

    const up = nextPageShellScrollState(smallUp, metrics({ scrollTop: 190 }));
    expect(up.chrome).toBe('top');
  });

  it('switches back to bottom when scrolling down again after scrolling up', () => {
    const down = nextPageShellScrollState(
      INITIAL_PAGE_SHELL_SCROLL_STATE,
      metrics({ scrollTop: 240 }),
    );
    const up = nextPageShellScrollState(down, metrics({ scrollTop: 180 }));
    expect(up.chrome).toBe('top');

    const downAgain = nextPageShellScrollState(up, metrics({ scrollTop: 230 }));
    expect(downAgain.chrome).toBe('bottom');
  });

  it('ignores synthetic scroll clamping at the bottom edge when clientHeight grows', () => {
    const down = nextPageShellScrollState(
      INITIAL_PAGE_SHELL_SCROLL_STATE,
      metrics({ scrollTop: 1000, scrollHeight: 1600, clientHeight: 600 }),
    );
    expect(down.chrome).toBe('bottom');

    const animated = nextPageShellScrollState(
      down,
      metrics({ scrollTop: 944, scrollHeight: 1600, clientHeight: 656 }),
    );
    expect(animated.chrome).toBe('bottom');
    expect(animated.lastClientHeight).toBe(656);
  });

  it('still detects scrolling up in the middle of the page right after clientHeight grows', () => {
    const down = nextPageShellScrollState(
      INITIAL_PAGE_SHELL_SCROLL_STATE,
      metrics({ scrollTop: 240, scrollHeight: 1600, clientHeight: 600 }),
    );
    expect(down.chrome).toBe('bottom');

    const upAfterCollapse = nextPageShellScrollState(
      down,
      metrics({ scrollTop: 100, scrollHeight: 1600, clientHeight: 656 }),
    );
    expect(upAfterCollapse.chrome).toBe('top');
  });

  it('ignores rubber-band overscroll at the bottom edge', () => {
    const atBottom = nextPageShellScrollState(
      INITIAL_PAGE_SHELL_SCROLL_STATE,
      metrics({ scrollTop: 1000, scrollHeight: 1600, clientHeight: 600 }),
    );
    expect(atBottom.chrome).toBe('bottom');

    const overscrolled = nextPageShellScrollState(
      atBottom,
      metrics({ scrollTop: 1040, scrollHeight: 1600, clientHeight: 600 }),
    );
    const settled = nextPageShellScrollState(
      overscrolled,
      metrics({ scrollTop: 1000, scrollHeight: 1600, clientHeight: 600 }),
    );
    expect(settled.chrome).toBe('bottom');
  });

  it('shows top when returning to the top edge from bottom state', () => {
    const down = nextPageShellScrollState(
      INITIAL_PAGE_SHELL_SCROLL_STATE,
      metrics({ scrollTop: 100 }),
    );
    const top = nextPageShellScrollState(down, metrics({ scrollTop: 0 }));
    expect(top.chrome).toBe('top');
  });
});
