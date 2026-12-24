// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRotationTimer } from './use-rotation-timer';

describe('useRotationTimer', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('fires after delayMs, restarts when resetKey changes, and cleans up on unmount', () => {
    const onAdvance = vi.fn();

    function Probe({ delayMs, resetKey }: { delayMs: number | null; resetKey: number }) {
      useRotationTimer(delayMs, onAdvance, resetKey);
      return null;
    }

    act(() => root.render(<Probe delayMs={5000} resetKey={0} />));
    act(() => vi.advanceTimersByTime(4900));
    expect(onAdvance).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(100));
    expect(onAdvance).toHaveBeenCalledTimes(1);

    act(() => root.render(<Probe delayMs={8000} resetKey={1} />));
    act(() => vi.advanceTimersByTime(7900));
    expect(onAdvance).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(100));
    expect(onAdvance).toHaveBeenCalledTimes(2);

    act(() => root.render(<Probe delayMs={null} resetKey={2} />));
    act(() => vi.advanceTimersByTime(60_000));
    expect(onAdvance).toHaveBeenCalledTimes(2);

    act(() => root.render(<Probe delayMs={3000} resetKey={3} />));
    act(() => root.unmount());
    act(() => vi.advanceTimersByTime(5000));
    expect(onAdvance).toHaveBeenCalledTimes(2);
  });
});
