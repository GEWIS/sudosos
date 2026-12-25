// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLongPress, type UseLongPressOptions } from './use-long-press';

function Target(props: UseLongPressOptions) {
  const handlers = useLongPress(props);
  return (
    <button type="button" {...handlers}>
      Settings
    </button>
  );
}

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useLongPress', () => {
  it('triggers onClick on a short tap without firing onLongPress', () => {
    const onLongPress = vi.fn();
    const onClick = vi.fn();
    render(<Target onClick={onClick} onLongPress={onLongPress} />);
    const button = screen.getByRole('button', { name: 'Settings' });

    fireEvent.pointerDown(button, { pointerType: 'mouse', button: 0 });
    wait(699);
    fireEvent.pointerUp(button);
    fireEvent.click(button);
    wait(700);

    expect(onLongPress).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('triggers onLongPress after default 700ms and suppresses the trailing click', () => {
    const onLongPress = vi.fn();
    const onClick = vi.fn();
    render(<Target onClick={onClick} onLongPress={onLongPress} />);
    const button = screen.getByRole('button', { name: 'Settings' });

    fireEvent.pointerDown(button, { pointerType: 'mouse', button: 0 });
    wait(699);
    expect(onLongPress).not.toHaveBeenCalled();
    wait(1);
    expect(onLongPress).toHaveBeenCalledTimes(1);

    fireEvent.pointerUp(button);
    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    fireEvent(button, clickEvent);

    expect(clickEvent.defaultPrevented).toBe(true);
    expect(onClick).not.toHaveBeenCalled();

    const followUp = new MouseEvent('click', { bubbles: true, cancelable: true });
    fireEvent(button, followUp);
    expect(followUp.defaultPrevented).toBe(false);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('respects a custom delayMs', () => {
    const onLongPress = vi.fn();
    render(<Target delayMs={250} onLongPress={onLongPress} />);
    const button = screen.getByRole('button', { name: 'Settings' });

    fireEvent.pointerDown(button, { pointerType: 'touch', button: 0 });
    wait(249);
    expect(onLongPress).not.toHaveBeenCalled();
    wait(1);
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it('aborts the pending long press on pointerLeave and pointerCancel', () => {
    const onLongPress = vi.fn();
    render(<Target onLongPress={onLongPress} />);
    const button = screen.getByRole('button', { name: 'Settings' });

    fireEvent.pointerDown(button, { pointerType: 'mouse', button: 0 });
    wait(500);
    fireEvent.pointerLeave(button);
    wait(1_000);
    expect(onLongPress).not.toHaveBeenCalled();

    fireEvent.pointerDown(button, { pointerType: 'touch', button: 0 });
    wait(500);
    fireEvent.pointerCancel(button);
    wait(1_000);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('ignores non-primary mouse buttons', () => {
    const onLongPress = vi.fn();
    render(<Target onLongPress={onLongPress} />);
    const button = screen.getByRole('button', { name: 'Settings' });

    fireEvent.pointerDown(button, { pointerType: 'mouse', button: 2 });
    wait(1_000);
    expect(onLongPress).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fires onClick for keyboard activation without pointerDown and tolerates missing onClick', () => {
    const onLongPress = vi.fn();
    const onClick = vi.fn();
    const { rerender } = render(<Target onClick={onClick} onLongPress={onLongPress} />);
    const button = screen.getByRole('button', { name: 'Settings' });

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onLongPress).not.toHaveBeenCalled();

    rerender(<Target onLongPress={onLongPress} />);
    expect(() => fireEvent.click(button)).not.toThrow();
  });

  it('prevents contextmenu while pressing or right after triggering, but not when idle', () => {
    const onLongPress = vi.fn();
    render(<Target onLongPress={onLongPress} />);
    const button = screen.getByRole('button', { name: 'Settings' });

    const idleEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    fireEvent(button, idleEvent);
    expect(idleEvent.defaultPrevented).toBe(false);

    fireEvent.pointerDown(button, { pointerType: 'touch', button: 0 });
    const activeEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    fireEvent(button, activeEvent);
    expect(activeEvent.defaultPrevented).toBe(true);

    wait(700);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    const triggeredEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    fireEvent(button, triggeredEvent);
    expect(triggeredEvent.defaultPrevented).toBe(true);
  });

  it('uses the latest callbacks without resetting an active timer and clears prior timers', () => {
    const firstLongPress = vi.fn();
    const secondLongPress = vi.fn();
    const firstClick = vi.fn();
    const secondClick = vi.fn();
    const { rerender } = render(<Target onClick={firstClick} onLongPress={firstLongPress} />);
    const button = screen.getByRole('button', { name: 'Settings' });

    fireEvent.pointerDown(button, { pointerType: 'mouse', button: 0 });
    wait(400);
    fireEvent.pointerDown(button, { pointerType: 'mouse', button: 0 });
    wait(400);
    rerender(<Target onClick={secondClick} onLongPress={secondLongPress} />);
    wait(299);
    expect(firstLongPress).not.toHaveBeenCalled();
    expect(secondLongPress).not.toHaveBeenCalled();
    wait(1);
    expect(firstLongPress).not.toHaveBeenCalled();
    expect(secondLongPress).toHaveBeenCalledTimes(1);

    fireEvent.click(button);
    fireEvent.click(button);
    expect(firstClick).not.toHaveBeenCalled();
    expect(secondClick).toHaveBeenCalledTimes(1);
  });

  it('clears any pending timer on unmount', () => {
    const onLongPress = vi.fn();
    const { unmount } = render(<Target onLongPress={onLongPress} />);
    const button = screen.getByRole('button', { name: 'Settings' });

    fireEvent.pointerDown(button, { pointerType: 'mouse', button: 0 });
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    wait(1_000);
    expect(onLongPress).not.toHaveBeenCalled();
  });
});
