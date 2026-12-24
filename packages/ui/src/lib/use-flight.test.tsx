// @vitest-environment happy-dom
import { within } from '@testing-library/react';
import { act, useLayoutEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFlight } from './use-flight';

let host: HTMLDivElement;
let root: Root;
const current: { fly: ReturnType<typeof useFlight>['fly'] } = { fly: () => undefined };

function Probe({ onFly }: { onFly: (fn: ReturnType<typeof useFlight>['fly']) => void }) {
  const flight = useFlight();
  useLayoutEffect(() => {
    onFly(flight.fly);
  }, [flight.fly, onFly]);
  return flight.layer;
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

function mockRect(el: Element, rect: { left: number; top: number; width: number; height: number }) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    width: rect.width,
    height: rect.height,
    toJSON: () => ({}),
  });
}

function buildProductCard(options?: { image?: string | null }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'tile-cola';
  button.className = 'flex flex-col rounded-xl bg-card p-2';
  button.tabIndex = 0;
  button.disabled = true;
  button.setAttribute('data-testid', 'product-tile');
  button.setAttribute('aria-label', 'Cola');
  button.setAttribute('aria-pressed', 'true');
  button.setAttribute('aria-disabled', 'true');
  button.setAttribute('role', 'button');
  button.style.transform = 'scale(0.955)';
  button.style.margin = '8px';

  if (options?.image !== null) {
    const img = document.createElement('img');
    img.src = options?.image ?? 'https://example.test/cola.png';
    img.alt = 'Cola';
    img.setAttribute('data-testid', 'tile-img');
    button.append(img);
  }

  const title = document.createElement('span');
  title.id = 'tile-title';
  title.textContent = 'Cola';
  title.setAttribute('data-testid', 'tile-title');
  title.setAttribute('aria-label', 'Cola title');
  title.setAttribute('tabindex', '0');
  title.setAttribute('role', 'heading');
  button.append(title);

  const price = document.createElement('span');
  price.textContent = 'EUR 1.50';
  button.append(price);

  return button;
}

function stubAnimate() {
  const animate = vi.fn(
    (
      _keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
      _options?: number | KeyframeAnimationOptions,
    ) => ({ cancel: vi.fn() }) as unknown as Animation,
  );
  const original = HTMLElement.prototype.animate;
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    value: animate,
  });
  return {
    animate,
    restore: () => {
      if (original === undefined) {
        delete (HTMLElement.prototype as { animate?: unknown }).animate;
      } else {
        Object.defineProperty(HTMLElement.prototype, 'animate', {
          configurable: true,
          value: original,
        });
      }
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mockReducedMotion(false);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <Probe
        onFly={(fn) => {
          current.fly = fn;
        }}
      />,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('useFlight', () => {
  it('clones the full product card as a sanitized non-button div and removes it within 550 ms', () => {
    const card = buildProductCard({ image: 'https://example.test/cola.png' });
    card.disabled = false;
    mockRect(card, { left: 40, top: 80, width: 144, height: 204 });
    host.append(card);

    const to = document.createElement('li');
    const layer = host.querySelector('[data-testid="flight-layer"]')!;
    expect(layer.className).toContain('pointer-events-none');
    expect(within(host).queryAllByRole('button')).toHaveLength(1);

    act(() => current.fly(card, to));

    const items = host.querySelectorAll('[data-testid="flight-item"]');
    expect(items).toHaveLength(1);
    const wrapper = items[0] as HTMLDivElement;
    expect(wrapper.className).toContain('fixed');
    expect(wrapper.className).toContain('overflow-hidden');
    expect(wrapper.className).toContain('rounded-xl');
    expect(wrapper.className).toContain('shadow-lg');
    expect(wrapper.style.width).toBe('144px');
    expect(wrapper.style.height).toBe('204px');

    const clone = wrapper.firstElementChild as HTMLElement;
    expect(clone.tagName).toBe('DIV');
    expect(clone.className).toContain('bg-card');
    expect(clone.getAttribute('aria-hidden')).toBe('true');
    expect(clone.getAttribute('id')).toBeNull();
    expect(clone.getAttribute('tabindex')).toBeNull();
    expect(clone.getAttribute('data-testid')).toBeNull();
    expect(clone.getAttribute('aria-label')).toBeNull();
    expect(clone.getAttribute('aria-pressed')).toBeNull();
    expect(clone.getAttribute('aria-disabled')).toBeNull();
    expect(clone.getAttribute('disabled')).toBeNull();
    expect(clone.getAttribute('role')).toBeNull();
    expect(clone.style.pointerEvents).toBe('none');
    expect(clone.style.userSelect).toBe('none');
    expect(clone.style.margin).toBe('0px');
    expect(clone.style.width).toBe('100%');
    expect(clone.style.height).toBe('100%');
    expect(clone.style.transform).toBe('none');

    expect(clone.textContent).toContain('Cola');
    expect(clone.textContent).toContain('EUR 1.50');
    expect(clone.querySelector('img')?.getAttribute('src')).toBe('https://example.test/cola.png');
    expect(clone.querySelector('[data-testid]')).toBeNull();
    expect(clone.querySelector('[id]')).toBeNull();
    expect(clone.querySelector('[role]')).toBeNull();
    expect(clone.querySelector('[tabindex]')).toBeNull();
    expect(clone.querySelector('[aria-label]')).toBeNull();
    expect(within(host).queryAllByRole('button')).toHaveLength(1);

    act(() => vi.advanceTimersByTime(550));
    expect(host.querySelectorAll('[data-testid="flight-item"]')).toHaveLength(0);
    card.remove();
  });

  it('clones cards without an image and preserves title and price', () => {
    const card = buildProductCard({ image: null });
    const to = document.createElement('li');

    act(() => current.fly(card, to, null));

    const item = host.querySelector('[data-testid="flight-item"]') as HTMLDivElement;
    expect(item.style.width).toBe('56px');
    expect(item.style.height).toBe('56px');
    expect(item.querySelector('img')).toBeNull();
    expect(item.textContent).toContain('Cola');
    expect(item.textContent).toContain('EUR 1.50');
  });

  it('lets several flights overlap and removes each on its own schedule', () => {
    const from = document.createElement('button');
    const to = document.createElement('li');
    act(() => current.fly(from, to));
    act(() => vi.advanceTimersByTime(100));
    act(() => current.fly(from, to));
    expect(host.querySelectorAll('[data-testid="flight-item"]')).toHaveLength(2);

    act(() => vi.advanceTimersByTime(400));
    expect(host.querySelectorAll('[data-testid="flight-item"]')).toHaveLength(1);

    act(() => vi.advanceTimersByTime(100));
    expect(host.querySelectorAll('[data-testid="flight-item"]')).toHaveLength(0);
  });

  it('does not fly when reduced motion is preferred', () => {
    mockReducedMotion(true);
    const from = buildProductCard();
    const to = document.createElement('li');
    act(() => current.fly(from, to));
    expect(host.querySelectorAll('[data-testid="flight-item"]')).toHaveLength(0);
  });

  it('clears pending flight timers on unmount', () => {
    const from = document.createElement('button');
    const to = document.createElement('li');
    act(() => current.fly(from, to));
    act(() => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves deferred targets during commit and animates from full opacity to zero', () => {
    const { animate, restore } = stubAnimate();
    try {
      const from = buildProductCard();
      mockRect(from, { left: 100, top: 200, width: 144, height: 204 });

      let triggerAdd: (() => void) | null = null;
      const resolver = vi.fn(() => {
        const thumb = host.querySelector('[data-testid="cart-thumb"]');
        if (thumb) mockRect(thumb, { left: 500, top: 100, width: 40, height: 40 });
        return thumb;
      });

      function SiblingOrderProbe() {
        const [added, setAdded] = useState(false);
        const flight = useFlight();
        useLayoutEffect(() => {
          triggerAdd = () => {
            setAdded(true);
            flight.fly(from, resolver);
          };
        }, [flight]);
        return (
          <>
            {added ? <div data-testid="cart-thumb" /> : null}
            {flight.layer}
          </>
        );
      }

      act(() => root.render(<SiblingOrderProbe />));
      act(() => triggerAdd!());

      expect(resolver).toHaveBeenCalledTimes(1);
      expect(animate).toHaveBeenCalledTimes(1);

      const dx = 520 - 172;
      const dy = 120 - 302;
      const arcLift = Math.min(54, Math.max(22, Math.abs(dx) * 0.09));
      const endScale = Math.max(0.22, Math.min(0.42, 40 / 204));

      expect(animate.mock.calls[0]?.[0]).toEqual([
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
      ]);
      expect(animate.mock.calls[0]?.[1]).toEqual({
        duration: 500,
        easing: 'cubic-bezier(0.25, 0.46, 0.35, 1)',
        fill: 'forwards',
      });
    } finally {
      restore();
    }
  });

  it('falls back to panel icon offset for large targets and origin for null targets', () => {
    const { animate, restore } = stubAnimate();
    try {
      const from = document.createElement('button');
      mockRect(from, { left: 100, top: 200, width: 120, height: 140 });

      const panel = document.createElement('aside');
      mockRect(panel, { left: 600, top: 50, width: 320, height: 500 });

      act(() => current.fly(from, panel));
      expect(animate).toHaveBeenCalledTimes(1);
      const panelDx = 600 + 24 - 160;
      const panelDy = 50 + 34 - 270;
      const expectedEndScale = 40 / 140;
      const panelKeyframes = animate.mock.calls[0]?.[0] as Keyframe[];
      expect(panelKeyframes[3]).toEqual({
        offset: 1,
        transform: `translate(calc(-50% + ${panelDx}px), calc(-50% + ${panelDy}px)) scale(${expectedEndScale})`,
        opacity: 0,
      });

      act(() => current.fly(from, () => null));
      expect(animate).toHaveBeenCalledTimes(2);
      const nullKeyframes = animate.mock.calls[1]?.[0] as Keyframe[];
      expect(nullKeyframes[1]).toEqual({
        offset: 0.35,
        transform: 'translate(calc(-50% + 0px), calc(-50% + -22px)) scale(0.8)',
        opacity: 0.92,
      });
      expect(nullKeyframes[3]).toEqual({
        offset: 1,
        transform: `translate(calc(-50% + 0px), calc(-50% + 0px)) scale(${expectedEndScale})`,
        opacity: 0,
      });
    } finally {
      restore();
    }
  });
});
