// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSound } from './use-sound';

const play = vi.fn<(this: HTMLMediaElement) => Promise<void>>();
const pause = vi.fn();
const played = () => play.mock.contexts.map((audio) => new URL(audio.src, 'http://till').pathname);

beforeEach(() => {
  vi.resetAllMocks();
  play.mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useSound', () => {
  it('plays only when asked, and from the start each time', () => {
    const { result } = renderHook(() => useSound('/sounds/a.wav'));
    expect(play).not.toHaveBeenCalled();
    result.current.play();
    play.mock.contexts[0]!.currentTime = 2;
    result.current.play();
    expect(played()).toEqual(['/sounds/a.wav', '/sounds/a.wav']);
    expect(play.mock.contexts[1]!.currentTime).toBe(0);
  });

  it.each([
    ['is refused', () => Promise.reject(new DOMException('No touch yet', 'NotAllowedError'))],
    [
      'throws',
      () => {
        throw new Error('No audio');
      },
    ],
  ])('goes on when a sound %s', async (_, refuse) => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    play.mockImplementation(refuse);
    const { result } = renderHook(() => useSound('/sounds/a.wav'));
    expect(() => result.current.play()).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('keeps the same play function, which plays the newest sound', () => {
    const { result, rerender } = renderHook(({ url }) => useSound(url), {
      initialProps: { url: '/sounds/a.wav' },
    });
    const { play: first } = result.current;
    rerender({ url: '/sounds/b.wav' });
    expect(result.current.play).toBe(first);
    first();
    expect(played()).toEqual(['/sounds/b.wav']);
  });

  it('starts nothing after it is gone, and does not cut off a sound that plays', () => {
    const { result, unmount } = renderHook(() => useSound('/sounds/a.wav'));
    result.current.play();
    unmount();
    result.current.play();
    expect(play).toHaveBeenCalledTimes(1);
    expect(pause).not.toHaveBeenCalled();
  });
});
