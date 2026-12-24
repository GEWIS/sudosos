// @vitest-environment happy-dom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { idleDeadline, TILL_IDLE_MS, useIdleTimer } from '../index';

type TimerInput = Omit<Parameters<typeof useIdleTimer>[0], 'onIdle'>;

const NOW = new Date('2026-12-24T12:00:00Z');

describe('the idle deadline', () => {
  it('is the earlier of the idle time and the end', () => {
    expect(idleDeadline({ lastActivityAt: 1000, idleMs: 500 })).toBe(1500);
    expect(idleDeadline({ lastActivityAt: 1000, idleMs: 500, endsAt: 1200 })).toBe(1200);
    expect(idleDeadline({ lastActivityAt: 1000, idleMs: 500, endsAt: 9000 })).toBe(1500);
  });

  it('gives a till 30 seconds', () => {
    expect(TILL_IDLE_MS).toBe(30_000);
  });
});

describe('the idle timer', () => {
  let host: HTMLDivElement;
  let root: Root;
  const onIdle = vi.fn<() => void>();
  const onClick = vi.fn<() => void>();

  function Till(input: TimerInput) {
    const [locked, setLocked] = useState(false);
    useIdleTimer({
      ...input,
      onIdle: () => {
        onIdle();
        setLocked(true);
      },
    });
    return (
      <>
        <div data-testid="list" />
        {!locked && <button onClick={onClick}>Pay</button>}
      </>
    );
  }

  function render(input: TimerInput) {
    act(() => root.render(<Till {...input} />));
  }

  function wait(ms: number) {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  }

  function dispatch(type: string, target: EventTarget = document.body) {
    act(() => {
      target.dispatchEvent(new Event(type, { bubbles: type !== 'scroll' }));
    });
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ now: NOW });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    onIdle.mockReset();
    onClick.mockReset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('locks 30 seconds after the last activity', () => {
    render({ enabled: true });
    wait(29_000);
    dispatch('pointerdown');
    wait(29_900);
    expect(onIdle).not.toHaveBeenCalled();
    wait(100);
    expect(onIdle).toHaveBeenCalledTimes(1);
    wait(60_000);
    dispatch('pointerdown');
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it.each(['pointerdown', 'pointermove', 'wheel', 'scroll', 'keydown', 'touchstart'])(
    'counts %s as activity',
    (type) => {
      render({ enabled: true });
      wait(20_000);
      dispatch(type, host.querySelector('[data-testid="list"]')!);
      wait(29_999);
      expect(onIdle).not.toHaveBeenCalled();
      wait(1);
      expect(onIdle).toHaveBeenCalledTimes(1);
    },
  );

  it('locks at the end, also while someone is active', () => {
    render({ enabled: true, endsAt: NOW.getTime() + 10_000 });
    for (let second = 0; second < 9; second += 1) {
      wait(1000);
      dispatch('pointerdown');
    }
    wait(999);
    expect(onIdle).not.toHaveBeenCalled();
    wait(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('locks on a touch after the deadline, before the click lands', () => {
    render({ enabled: true });
    const button = host.querySelector('button')!;
    vi.setSystemTime(Date.now() + 40_000);
    act(() => {
      button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      button.click();
    });
    expect(onIdle).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
    wait(60_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('does nothing while disabled, and starts fresh when enabled', () => {
    render({ enabled: false });
    wait(60_000);
    dispatch('pointerdown');
    expect(onIdle).not.toHaveBeenCalled();
    render({ enabled: true });
    wait(29_999);
    expect(onIdle).not.toHaveBeenCalled();
    wait(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('forgets earlier activity when it is disabled', () => {
    render({ enabled: true });
    wait(20_000);
    render({ enabled: false });
    wait(60_000);
    render({ enabled: true });
    wait(29_999);
    expect(onIdle).not.toHaveBeenCalled();
    wait(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('does not count a new end as activity', () => {
    render({ enabled: true, endsAt: NOW.getTime() + 60_000 });
    wait(20_000);
    render({ enabled: true, endsAt: NOW.getTime() + 90_000 });
    wait(10_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });
});
