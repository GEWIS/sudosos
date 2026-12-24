// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCountdown, useLatest, useRepeat } from './use-countdown';

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useCountdown', () => {
  const count = (onZero: () => void) =>
    renderHook(({ running, done }) => useCountdown({ running, from: 3, onZero: done }), {
      initialProps: { running: false, done: onZero },
    });

  it('counts down from the start and reports zero once', () => {
    const onZero = vi.fn();
    const { result, rerender } = count(onZero);
    wait(5_000);
    expect(result.current).toBe(3);
    rerender({ running: true, done: onZero });
    const seen = [result.current];
    for (let second = 0; second < 3; second += 1) {
      expect(onZero).not.toHaveBeenCalled();
      wait(1_000);
      seen.push(result.current);
    }
    expect(seen).toEqual([3, 2, 1, 0]);
    wait(10_000);
    expect(result.current).toBe(0);
    expect(onZero).toHaveBeenCalledTimes(1);
  });

  it('starts again from the top after it was stopped', () => {
    const onZero = vi.fn();
    const { result, rerender } = count(onZero);
    rerender({ running: true, done: onZero });
    wait(2_900);
    rerender({ running: false, done: onZero });
    wait(5_000);
    expect(onZero).not.toHaveBeenCalled();
    rerender({ running: true, done: onZero });
    expect(result.current).toBe(3);
    wait(2_999);
    expect(onZero).not.toHaveBeenCalled();
    wait(1);
    expect(onZero).toHaveBeenCalledTimes(1);
  });

  it('calls the newest callback, and nothing after it is gone', () => {
    const [older, newer] = [vi.fn(), vi.fn()];
    const { rerender, unmount } = count(older);
    rerender({ running: true, done: older });
    rerender({ running: true, done: newer });
    wait(3_000);
    expect(older).not.toHaveBeenCalled();
    expect(newer).toHaveBeenCalledTimes(1);
    rerender({ running: false, done: newer });
    rerender({ running: true, done: newer });
    unmount();
    wait(10_000);
    expect(newer).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('calls onTick on every remaining second and resets when from changes', () => {
    const onTick = vi.fn();
    const onZero = vi.fn();
    const { result, rerender } = renderHook(
      ({ running, from }) => useCountdown({ running, from, onTick, onZero }),
      { initialProps: { running: true, from: 3 } },
    );
    wait(2_000);
    expect(onTick.mock.calls).toEqual([[2], [1]]);
    expect(result.current).toBe(1);
    rerender({ running: true, from: 2 });
    expect(result.current).toBe(2);
    wait(1_000);
    expect(result.current).toBe(1);
    expect(onZero).not.toHaveBeenCalled();
    wait(1_000);
    expect(onZero).toHaveBeenCalledTimes(1);
  });

  it('reports zero right away when from is zero', () => {
    const onZero = vi.fn();
    const { result } = renderHook(() => useCountdown({ running: true, from: 0, onZero }));
    expect(result.current).toBe(0);
    wait(0);
    expect(onZero).toHaveBeenCalledTimes(1);
  });
});

describe('useLatest', () => {
  it('returns the newest render value from an older getter', () => {
    const { result, rerender } = renderHook(({ value }) => useLatest(value), {
      initialProps: { value: 1 },
    });
    const read = result.current;
    rerender({ value: 4 });
    expect(read()).toBe(4);
  });
});

describe('useRepeat', () => {
  const repeat = (onTick: () => void) =>
    renderHook(({ delay, tick }) => useRepeat(delay, tick), {
      initialProps: { delay: 3_000 as number | null, tick: onTick },
    });

  it('calls the newest callback after every delay', () => {
    const [older, newer] = [vi.fn(), vi.fn()];
    const { rerender } = repeat(older);
    wait(2_999);
    expect(older).not.toHaveBeenCalled();
    wait(1);
    expect(older).toHaveBeenCalledTimes(1);
    wait(2_000);
    rerender({ delay: 3_000, tick: newer });
    wait(1_000);
    wait(3_000);
    expect(older).toHaveBeenCalledTimes(1);
    expect(newer).toHaveBeenCalledTimes(2);
  });

  it('waits the whole delay again after a pause', () => {
    const onTick = vi.fn();
    const { rerender } = repeat(onTick);
    wait(2_000);
    rerender({ delay: null, tick: onTick });
    wait(60_000);
    rerender({ delay: 3_000, tick: onTick });
    wait(2_999);
    expect(onTick).not.toHaveBeenCalled();
    wait(1);
    expect(onTick).toHaveBeenCalledTimes(1);
  });

  it('stops when it is gone', () => {
    const onTick = vi.fn();
    repeat(onTick).unmount();
    wait(10_000);
    expect(onTick).not.toHaveBeenCalled();
  });
});
