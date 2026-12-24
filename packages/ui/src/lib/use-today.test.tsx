// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNow, useToday } from './use-today';

describe('useToday', () => {
  let host: HTMLDivElement;
  let root: Root;
  const renders = vi.fn<(today: number) => void>();

  function Probe() {
    renders(useToday());
    return null;
  }

  beforeEach(() => {
    renders.mockClear();
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 23, 58, 30) });
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(<Probe />));
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('gives the start of the day and renders again only at midnight', () => {
    expect(renders).toHaveBeenLastCalledWith(new Date(2026, 11, 24).getTime());
    act(() => vi.advanceTimersByTime(89_999));
    expect(renders).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1));
    expect(renders).toHaveBeenCalledTimes(2);
    expect(renders).toHaveBeenLastCalledWith(new Date(2026, 11, 25).getTime());
  });

  it('notices within a minute that the device slept through midnight', () => {
    vi.setSystemTime(new Date(2026, 11, 26, 8, 0));
    act(() => vi.advanceTimersByTime(60_000));
    expect(renders).toHaveBeenLastCalledWith(new Date(2026, 11, 26).getTime());
  });

  it('stops its timer on unmount', () => {
    act(() => root.render(null));
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('useNow', () => {
  const seen = vi.fn<(now: number) => void>();
  function Clock() {
    seen(useNow());
    return null;
  }

  it('follows the time while it is mounted, ten seconds behind at most', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 21, 0, 4) });
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const root = createRoot(document.createElement('div'));
    act(() => root.render(<Clock />));
    expect(seen).toHaveBeenLastCalledWith(Date.now());
    for (let minute = 0; minute < 3; minute += 1) {
      const behind = Date.now() - seen.mock.lastCall![0];
      expect(behind).toBeGreaterThanOrEqual(0);
      expect(behind).toBeLessThanOrEqual(10_000);
      act(() => vi.advanceTimersByTime(67_000));
    }
    act(() => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});
