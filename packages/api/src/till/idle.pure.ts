export const TILL_IDLE_MS = 30_000;

export function idleDeadline({
  lastActivityAt,
  idleMs,
  endsAt = Number.POSITIVE_INFINITY,
}: {
  lastActivityAt: number;
  idleMs: number;
  endsAt?: number;
}): number {
  return Math.min(lastActivityAt + idleMs, endsAt);
}
