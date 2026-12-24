import type { TillPairingFailure } from '@sudosos/api';
import { expect, it } from 'vitest';
import en from '../locales/en.json';
import { endsLinkedSession, pairFailureKey } from './pair-failure.pure';

const messages: [TillPairingFailure, string][] = [
  ['wrong-code', en.failure.wrongCode],
  ['session-ended', en.failure.sessionEnded],
  ['already-approved', en.failure.alreadyApproved],
  ['till-not-found', en.failure.tillNotFound],
  ['forbidden', en.failure.forbidden],
  ['maintenance', en.failure.maintenance],
  ['network', en.failure.network],
  ['unknown', en.failure.unknown],
];

it.each(messages)('explains %s with its own message', (failure, message) => {
  const key = pairFailureKey(failure).replace('failure.', '') as keyof typeof en.failure;
  expect(en.failure[key]).toBe(message);
});

it('gives up the linked session only when the till must have a new one', () => {
  expect(messages.map(([failure]) => failure).filter(endsLinkedSession)).toEqual(['session-ended', 'already-approved']);
});
