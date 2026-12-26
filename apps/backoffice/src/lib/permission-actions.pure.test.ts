import { describe, expect, it } from 'vitest';
import { compareActions, isKnownAction, KNOWN_ACTIONS } from './permission-actions.pure';

describe('permission actions', () => {
  it('recognises only the actions the backend checks', () => {
    expect(isKnownAction('acceptToS')).toBe(true);
    expect(isKnownAction('retry')).toBe(true);
    expect(isKnownAction('frobnicate')).toBe(false);
  });

  it('puts reading first and unknown actions last, by name', () => {
    expect(['zap', 'cancel', 'delete', 'frob', 'update', 'get', 'create'].sort(compareActions)).toEqual([
      'get',
      'create',
      'update',
      'delete',
      'cancel',
      'frob',
      'zap',
    ]);
    expect([...KNOWN_ACTIONS].sort(compareActions)).toEqual([...KNOWN_ACTIONS]);
  });
});
