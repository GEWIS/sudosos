import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SlidingPillTrack } from './SlidingPillTrack';

function setItemGeometry(el: HTMLElement, left: number, width: number) {
  Object.defineProperty(el, 'offsetLeft', { configurable: true, value: left });
  Object.defineProperty(el, 'offsetWidth', { configurable: true, value: width });
}

function parsePillX(pill: HTMLElement): number {
  const match = /translate3d\(([-\d.]+)px, 0, 0\)/.exec(pill.style.transform);
  return match ? Number(match[1]) : Number.NaN;
}

function parsePillW(pill: HTMLElement): number {
  return Number.parseFloat(pill.style.width);
}

function mockReducedMotion(reduced: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: reduced,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

function createRafController() {
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  const requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
    const id = nextId;
    nextId += 1;
    callbacks.set(id, cb);
    return id;
  });
  const cancelAnimationFrame = vi.fn((id: number) => {
    callbacks.delete(id);
  });
  vi.stubGlobal('requestAnimationFrame', requestAnimationFrame);
  vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrame);
  return {
    requestAnimationFrame,
    cancelAnimationFrame,
    pendingCount: () => callbacks.size,
    flushFrame: (now: number) => {
      const entries = [...callbacks.entries()];
      callbacks.clear();
      for (const [, cb] of entries) cb(now);
    },
  };
}

function renderTrack(
  activeKey: string,
  geometry: Record<string, { left: number; width: number }> = {
    drinks: { left: 4, width: 80 },
    snacks: { left: 88, width: 100 },
    candy: { left: 192, width: 70 },
  },
) {
  const setRef = (key: string) => (node: HTMLButtonElement | null) => {
    if (!node) return;
    const rect = geometry[key];
    if (rect) setItemGeometry(node, rect.left, rect.width);
  };

  return (
    <SlidingPillTrack activeKey={activeKey} className="bg-muted p-1" pillClassName="bg-card">
      <button data-pill-key="drinks" ref={setRef('drinks')} type="button">
        Drinks
      </button>
      <button data-pill-key="snacks" ref={setRef('snacks')} type="button">
        Snacks
      </button>
      <button data-pill-key="candy" ref={setRef('candy')} type="button">
        Candy
      </button>
    </SlidingPillTrack>
  );
}

beforeEach(() => {
  mockReducedMotion(false);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SlidingPillTrack', () => {
  it('snaps immediately on first mount without scheduling requestAnimationFrame', () => {
    const raf = createRafController();
    const { getByTestId } = render(renderTrack('drinks'));
    const pill = getByTestId('sliding-pill');

    expect(raf.requestAnimationFrame).not.toHaveBeenCalled();
    expect(pill.style.transform).toBe('translate3d(4px, 0, 0)');
    expect(pill.style.width).toBe('80px');
    expect(pill.style.opacity).toBe('');
  });

  it('animates smoothly through spring steps when activeKey changes and settles on target', () => {
    const raf = createRafController();
    const { getByTestId, rerender } = render(renderTrack('drinks'));
    const pill = getByTestId('sliding-pill');

    rerender(renderTrack('snacks'));
    expect(raf.requestAnimationFrame).toHaveBeenCalledTimes(1);

    raf.flushFrame(16);
    const midX = parsePillX(pill);
    const midW = parsePillW(pill);
    expect(midX).toBeGreaterThan(4);
    expect(midX).toBeLessThan(88);
    expect(midW).toBeGreaterThan(80);
    expect(midW).toBeLessThan(100);

    let now = 32;
    for (let step = 0; step < 120 && raf.pendingCount() > 0; step += 1) {
      raf.flushFrame(now);
      now += 16;
    }

    expect(raf.pendingCount()).toBe(0);
    expect(pill.style.transform).toBe('translate3d(88px, 0, 0)');
    expect(pill.style.width).toBe('100px');
  });

  it('interrupts smoothly from live position and velocity on rapid activeKey changes', () => {
    const raf = createRafController();
    const { getByTestId, rerender } = render(renderTrack('drinks'));
    const pill = getByTestId('sliding-pill');

    rerender(renderTrack('candy'));
    raf.flushFrame(16);
    raf.flushFrame(32);
    const beforeInterruptX = parsePillX(pill);
    expect(beforeInterruptX).toBeGreaterThan(4);
    expect(beforeInterruptX).toBeLessThan(192);

    const callsBeforeInterrupt = raf.requestAnimationFrame.mock.calls.length;
    rerender(renderTrack('snacks'));
    expect(raf.requestAnimationFrame.mock.calls.length).toBe(callsBeforeInterrupt);
    expect(parsePillX(pill)).toBe(beforeInterruptX);

    let now = 48;
    for (let step = 0; step < 120 && raf.pendingCount() > 0; step += 1) {
      raf.flushFrame(now);
      now += 16;
    }

    expect(raf.pendingCount()).toBe(0);
    expect(pill.style.transform).toBe('translate3d(88px, 0, 0)');
    expect(pill.style.width).toBe('100px');
  });

  it('snaps without requestAnimationFrame when reduced motion is preferred', () => {
    mockReducedMotion(true);
    const raf = createRafController();
    const { getByTestId, rerender } = render(renderTrack('drinks'));
    const pill = getByTestId('sliding-pill');

    rerender(renderTrack('candy'));
    expect(raf.requestAnimationFrame).not.toHaveBeenCalled();
    expect(pill.style.transform).toBe('translate3d(192px, 0, 0)');
    expect(pill.style.width).toBe('70px');
  });

  it('snaps on ResizeObserver and window resize and cleans up on unmount', () => {
    const raf = createRafController();
    const disconnect = vi.fn();
    let resizeCallback: ResizeObserverCallback | null = null;

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = disconnect;
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    const geometry = {
      drinks: { left: 4, width: 80 },
      snacks: { left: 88, width: 100 },
      candy: { left: 192, width: 70 },
    };

    const { getByTestId, container, rerender, unmount } = render(renderTrack('drinks', geometry));
    const pill = getByTestId('sliding-pill');
    const drinksBtn = container.querySelector<HTMLElement>('[data-pill-key="drinks"]')!;

    setItemGeometry(drinksBtn, 12, 110);
    act(() => {
      resizeCallback?.([], {} as ResizeObserver);
    });
    expect(pill.style.transform).toBe('translate3d(12px, 0, 0)');
    expect(pill.style.width).toBe('110px');

    setItemGeometry(drinksBtn, 20, 130);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(pill.style.transform).toBe('translate3d(20px, 0, 0)');
    expect(pill.style.width).toBe('130px');

    rerender(renderTrack('snacks', geometry));
    expect(raf.pendingCount()).toBe(1);

    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(raf.cancelAnimationFrame).toHaveBeenCalledTimes(1);
  });

  it('hides the pill when activeKey does not match any child and snaps once matched', () => {
    const raf = createRafController();
    const { getByTestId, rerender } = render(renderTrack('missing'));
    const pill = getByTestId('sliding-pill');

    expect(pill.style.opacity).toBe('0');
    expect(raf.requestAnimationFrame).not.toHaveBeenCalled();

    rerender(renderTrack('snacks'));
    expect(raf.requestAnimationFrame).not.toHaveBeenCalled();
    expect(pill.style.opacity).toBe('');
    expect(pill.style.transform).toBe('translate3d(88px, 0, 0)');
    expect(pill.style.width).toBe('100px');
  });
});
