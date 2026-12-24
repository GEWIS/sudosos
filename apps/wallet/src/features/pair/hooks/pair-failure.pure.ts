import type { TillPairingFailure } from '@sudosos/api';

const FAILURE_KEYS = {
  'wrong-code': 'failure.wrongCode',
  'session-ended': 'failure.sessionEnded',
  'already-approved': 'failure.alreadyApproved',
  'till-not-found': 'failure.tillNotFound',
  forbidden: 'failure.forbidden',
  maintenance: 'failure.maintenance',
  network: 'failure.network',
  unknown: 'failure.unknown',
} as const satisfies Record<TillPairingFailure, string>;

export function pairFailureKey(failure: TillPairingFailure) {
  return FAILURE_KEYS[failure];
}

export function endsLinkedSession(failure: TillPairingFailure): boolean {
  return failure === 'session-ended' || failure === 'already-approved';
}
