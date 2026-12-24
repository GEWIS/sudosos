const TAP_MAX_TRAVEL_PX = 10;
const TAP_MAX_DURATION_MS = 350;
const SWIPE_MIN_TRAVEL_PX = 48;
const PREVIOUS_ZONE_RATIO = 0.3;

export type StoryGesture = 'next' | 'previous' | null;

export interface StoryPress {
  deltaX: number;
  deltaY: number;
  durationMs: number;
  startRatio: number;
}

export function readStoryGesture({ deltaX, deltaY, durationMs, startRatio }: StoryPress): StoryGesture {
  const travelX = Math.abs(deltaX);
  const travelY = Math.abs(deltaY);
  if (travelX >= SWIPE_MIN_TRAVEL_PX && travelX > travelY) return deltaX < 0 ? 'next' : 'previous';
  if (travelX > TAP_MAX_TRAVEL_PX || travelY > TAP_MAX_TRAVEL_PX) return null;
  if (durationMs > TAP_MAX_DURATION_MS) return null;
  return startRatio < PREVIOUS_ZONE_RATIO ? 'previous' : 'next';
}
