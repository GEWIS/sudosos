// @vitest-environment happy-dom
import { act, useLayoutEffect } from 'react';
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
  vi.useRealTimers();
});

describe('useFlight', () => {
  it('renders a non-interactive layer and removes a flight within 300 ms', () => {
    const from = document.createElement('button');
    const to = document.createElement('li');
    const layer = host.querySelector('[data-testid="flight-layer"]')!;
    expect(layer.className).toContain('pointer-events-none');

    act(() => current.fly(from, to, 'https://example.test/cola.png'));
    const items = host.querySelectorAll('[data-testid="flight-item"]');
    expect(items).toHaveLength(1);
    expect(items[0]!.querySelector('img')?.getAttribute('src')).toBe('https://example.test/cola.png');

    act(() => vi.advanceTimersByTime(300));
    expect(host.querySelectorAll('[data-testid="flight-item"]')).toHaveLength(0);
  });

  it('lets several flights overlap and removes each on its own schedule', () => {
    const from = document.createElement('button');
    const to = document.createElement('li');
    act(() => current.fly(from, to, null));
    act(() => vi.advanceTimersByTime(100));
    act(() => current.fly(from, to, null));
    expect(host.querySelectorAll('[data-testid="flight-item"]')).toHaveLength(2);

    act(() => vi.advanceTimersByTime(200));
    expect(host.querySelectorAll('[data-testid="flight-item"]')).toHaveLength(1);

    act(() => vi.advanceTimersByTime(100));
    expect(host.querySelectorAll('[data-testid="flight-item"]')).toHaveLength(0);
  });

  it('does not fly when reduced motion is preferred', () => {
    mockReducedMotion(true);
    const from = document.createElement('button');
    const to = document.createElement('li');
    act(() => current.fly(from, to, 'https://example.test/cola.png'));
    expect(host.querySelectorAll('[data-testid="flight-item"]')).toHaveLength(0);
  });

  it('clears pending flight timers on unmount', () => {
    const from = document.createElement('button');
    const to = document.createElement('li');
    act(() => current.fly(from, to, null));
    act(() => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
  });
});
