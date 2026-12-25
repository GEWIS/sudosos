// @vitest-environment happy-dom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { idleDeadline, TILL_IDLE_MS, useIdleTimer } from '../index';

type TimerInput = Omit<Parameters<typeof useIdleTimer>[0], 'onIdle'>;

const ACTIVITY = ['pointerdown', 'pointermove', 'wheel', 'scroll', 'keydown', 'touchstart'];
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

  let timer: ReturnType<typeof useIdleTimer>;

  function Till(input: TimerInput) {
    const [locked, setLocked] = useState(false);
    timer = useIdleTimer({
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

  it.each(ACTIVITY)(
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

  describe('when the clock is set back an hour after the last activity', () => {
    const HOUR = 3_600_000;

    function setClockBack() {
      vi.setSystemTime(Date.now() - HOUR);
    }

    it('still locks after 30 real seconds', () => {
      render({ enabled: true });
      wait(10_000);
      dispatch('pointerdown');
      setClockBack();
      wait(29_999);
      expect(onIdle).not.toHaveBeenCalled();
      wait(1);
      expect(onIdle).toHaveBeenCalledTimes(1);
    });

    it('locks on a touch after 31 real seconds, before the click lands', () => {
      render({ enabled: true });
      const button = host.querySelector('button')!;
      setClockBack();
      const realNow = performance.now();
      vi.spyOn(performance, 'now').mockImplementation(() => realNow + 31_000);
      act(() => {
        button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        button.click();
      });
      vi.mocked(performance.now).mockRestore();
      expect(onIdle).toHaveBeenCalledTimes(1);
      expect(onClick).not.toHaveBeenCalled();
      wait(60_000);
      expect(onIdle).toHaveBeenCalledTimes(1);
    });

    it('still locks at the end while someone is active, also when the timer starts again', () => {
      const endsAt = NOW.getTime() + 60_000;
      render({ enabled: true, endsAt });
      wait(10_000);
      dispatch('pointerdown');
      setClockBack();
      render({ enabled: true, endsAt, idleMs: 25_000 });
      for (let second = 10; second < 59; second += 1) {
        wait(1000);
        dispatch('pointerdown');
      }
      wait(999);
      expect(onIdle).not.toHaveBeenCalled();
      wait(1);
      expect(onIdle).toHaveBeenCalledTimes(1);
    });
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

  it('starts fresh for a new visit, also right after the last one ended', () => {
    render({ enabled: true, visit: 'first' });
    wait(30_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
    render({ enabled: true, visit: 'second' });
    wait(29_999);
    expect(onIdle).toHaveBeenCalledTimes(1);
    wait(1);
    expect(onIdle).toHaveBeenCalledTimes(2);
  });

  describe('when another listener asks before the timer has heard of an event', () => {
    it('expires at once after the deadline, and only once', () => {
      render({ enabled: true });
      vi.setSystemTime(NOW.getTime() + 30_000);
      act(() => {
        timer.expireIfIdle();
        expect(onIdle).toHaveBeenCalledTimes(1);
        expect(host.querySelector('button')).toBeNull();
      });
      act(() => timer.expireIfIdle());
      dispatch('keydown');
      wait(60_000);
      expect(onIdle).toHaveBeenCalledTimes(1);
    });

    it('leaves the deadline alone before it', () => {
      render({ enabled: true });
      wait(29_000);
      act(() => timer.expireIfIdle());
      expect(onIdle).not.toHaveBeenCalled();
      wait(1000);
      expect(onIdle).toHaveBeenCalledTimes(1);
    });

    it('does nothing while the timer is off', () => {
      render({ enabled: false });
      wait(60_000);
      act(() => timer.expireIfIdle());
      render({ enabled: true });
      render({ enabled: false });
      wait(60_000);
      act(() => timer.expireIfIdle());
      expect(onIdle).not.toHaveBeenCalled();
    });
  });

  describe('when a screen asks how long is left', () => {
    it('counts down, and starts again at an activity', () => {
      render({ enabled: true });
      expect(timer.msLeft()).toBe(30_000);
      wait(20_000);
      expect(timer.msLeft()).toBe(10_000);
      dispatch('pointermove');
      expect(timer.msLeft()).toBe(30_000);
    });

    it('answers with the end when that comes first', () => {
      render({ enabled: true, endsAt: NOW.getTime() + 12_000 });
      wait(5_000);
      dispatch('pointerdown');
      expect(timer.msLeft()).toBe(7_000);
    });

    it('has no answer while the timer is off or after it locked', () => {
      render({ enabled: false });
      expect(timer.msLeft()).toBeNull();
      render({ enabled: true });
      wait(30_000);
      expect(onIdle).toHaveBeenCalledTimes(1);
      expect(timer.msLeft()).toBeNull();
    });
  });

  it('removes its listeners and its timeout when it unmounts', () => {
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const timersBefore = vi.getTimerCount();
    render({ enabled: true });
    const listeners = added.mock.calls.filter(([type]) => ACTIVITY.includes(type));
    expect(listeners.map(([type]) => type)).toEqual(ACTIVITY);
    expect(vi.getTimerCount()).toBeGreaterThan(timersBefore);
    act(() => root.render(null));
    for (const call of listeners) expect(removed).toHaveBeenCalledWith(...call);
    expect(vi.getTimerCount()).toBe(timersBefore);
    dispatch('pointerdown');
    wait(60_000);
    expect(onIdle).not.toHaveBeenCalled();
    added.mockRestore();
    removed.mockRestore();
  });

  it('does not count a new end as activity', () => {
    render({ enabled: true, endsAt: NOW.getTime() + 60_000 });
    wait(20_000);
    render({ enabled: true, endsAt: NOW.getTime() + 90_000 });
    wait(10_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });
});
