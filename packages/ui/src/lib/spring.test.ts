import { describe, expect, it } from 'vitest';
import { isSpringSettled, stepCriticallyDampedSpring, type SpringState } from './spring';

describe('critically damped spring physics', () => {
  it('returns the current state unchanged when dt is zero or negative', () => {
    const initial: SpringState = { value: 10, velocity: 40 };
    expect(stepCriticallyDampedSpring(initial, 100, 0)).toBe(initial);
    expect(stepCriticallyDampedSpring(initial, 100, -0.016)).toBe(initial);
  });

  it('converges smoothly to target without overshooting from rest', () => {
    let state: SpringState = { value: 0, velocity: 0 };
    const target = 200;

    for (let frame = 0; frame < 60; frame += 1) {
      state = stepCriticallyDampedSpring(state, target, 1 / 60);
      expect(state.value).toBeLessThanOrEqual(target);
      expect(state.value).toBeGreaterThanOrEqual(0);
    }

    expect(isSpringSettled(state, target)).toBe(true);
    expect(state).toEqual({ value: target, velocity: 0 });
  });

  it('blends live velocity continuously when retargeted mid-flight', () => {
    let state: SpringState = { value: 0, velocity: 0 };
    for (let frame = 0; frame < 4; frame += 1) {
      state = stepCriticallyDampedSpring(state, 300, 1 / 60);
    }
    const midValue = state.value;
    const midVelocity = state.velocity;
    expect(midVelocity).toBeGreaterThan(200);

    const reversedStep = stepCriticallyDampedSpring(state, 40, 1 / 60);
    expect(reversedStep.value).toBeGreaterThan(midValue - 25);
    expect(reversedStep.velocity).toBeLessThan(midVelocity);

    let settled = reversedStep;
    for (let frame = 0; frame < 90; frame += 1) {
      settled = stepCriticallyDampedSpring(settled, 40, 1 / 60);
    }
    expect(settled).toEqual({ value: 40, velocity: 0 });
  });

  it('clamps large frame drops and respects custom thresholds', () => {
    const stepped = stepCriticallyDampedSpring(
      { value: 0, velocity: 0 },
      100,
      2,
      { response: 0.25 },
    );
    expect(stepped.value).toBeGreaterThan(0);
    expect(stepped.value).toBeLessThan(100);
    expect(isSpringSettled({ value: 99.8, velocity: 0.2 }, 100, { response: 0.25 })).toBe(true);
    expect(
      isSpringSettled(
        { value: 99.6, velocity: 0.5 },
        100,
        { response: 0.25, positionEpsilon: 0.5, velocityEpsilon: 1 },
      ),
    ).toBe(true);
    expect(
      stepCriticallyDampedSpring(
        { value: 99.98, velocity: 0.1 },
        100,
        1 / 60,
        { response: 0.25, positionEpsilon: 0.5, velocityEpsilon: 1 },
      ),
    ).toEqual({ value: 100, velocity: 0 });
  });
});
