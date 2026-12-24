import { describe, expect, it } from 'vitest';
import { readStoryGesture, type StoryPress } from './story-gesture.pure';

const tap: StoryPress = { deltaX: 0, deltaY: 0, durationMs: 90, startRatio: 0.5 };

describe('readStoryGesture', () => {
  it('goes forward on a tap and back on a tap near the left edge', () => {
    expect(readStoryGesture(tap)).toBe('next');
    expect(readStoryGesture({ ...tap, startRatio: 0.1 })).toBe('previous');
  });

  it('follows a horizontal swipe, wherever it started', () => {
    expect(readStoryGesture({ ...tap, deltaX: -80, startRatio: 0.1 })).toBe('next');
    expect(readStoryGesture({ ...tap, deltaX: 80, durationMs: 900 })).toBe('previous');
  });

  it('stays on the card after a long press, a scroll or a short drag', () => {
    expect(readStoryGesture({ ...tap, durationMs: 1200 })).toBeNull();
    expect(readStoryGesture({ ...tap, deltaX: -60, deltaY: 140 })).toBeNull();
    expect(readStoryGesture({ ...tap, deltaX: -25 })).toBeNull();
  });
});
