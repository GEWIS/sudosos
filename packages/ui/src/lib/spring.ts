export interface SpringState {
  value: number;
  velocity: number;
}

export interface SpringConfig {
  response: number;
  positionEpsilon?: number;
  velocityEpsilon?: number;
}

const DEFAULT_POSITION_EPSILON = 0.25;
const DEFAULT_VELOCITY_EPSILON = 0.5;

export const DEFAULT_SPRING: SpringConfig = {
  response: 0.28,
  positionEpsilon: DEFAULT_POSITION_EPSILON,
  velocityEpsilon: DEFAULT_VELOCITY_EPSILON,
};

export function stepCriticallyDampedSpring(
  state: SpringState,
  target: number,
  dtSeconds: number,
  config: SpringConfig = DEFAULT_SPRING,
): SpringState {
  const dt = Math.min(Math.max(dtSeconds, 0), 0.05);
  if (dt === 0) return state;

  const omega = (2 * Math.PI) / config.response;
  const x0 = state.value - target;
  const v0 = state.velocity;
  const decay = Math.exp(-omega * dt);
  const coeff = v0 + omega * x0;

  const nextValue = target + (x0 + coeff * dt) * decay;
  const nextVelocity = (v0 - omega * coeff * dt) * decay;

  const posEps = config.positionEpsilon ?? DEFAULT_POSITION_EPSILON;
  const velEps = config.velocityEpsilon ?? DEFAULT_VELOCITY_EPSILON;

  if (Math.abs(nextValue - target) <= posEps && Math.abs(nextVelocity) <= velEps) {
    return { value: target, velocity: 0 };
  }

  return { value: nextValue, velocity: nextVelocity };
}

export function isSpringSettled(
  state: SpringState,
  target: number,
  config: SpringConfig = DEFAULT_SPRING,
): boolean {
  const posEps = config.positionEpsilon ?? DEFAULT_POSITION_EPSILON;
  const velEps = config.velocityEpsilon ?? DEFAULT_VELOCITY_EPSILON;
  return Math.abs(state.value - target) <= posEps && Math.abs(state.velocity) <= velEps;
}
