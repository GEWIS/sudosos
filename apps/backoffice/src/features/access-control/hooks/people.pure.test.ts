import { ApiError } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  peoplePageCount,
  personChangeError,
  personChoices,
  personName,
  personNumber,
  personSearchStatus,
  takesManualAssignments,
  type RolePerson,
} from './people.pure';

const anna: RolePerson = {
  id: 31,
  firstName: 'Anna',
  lastName: 'de Vries',
  type: 'MEMBER',
  memberId: 7001,
  active: true,
};
const bar: RolePerson = {
  id: 40,
  firstName: 'Bar',
  lastName: '',
  type: 'ORGAN',
  active: false,
};

describe('personName', () => {
  it('leaves out what is missing and quotes the nickname', () => {
    expect(personName(anna)).toBe('Anna de Vries');
    expect(personName({ ...anna, nickname: 'Annie' })).toBe('Anna "Annie" de Vries');
    expect(personName(bar)).toBe('Bar');
  });
});

describe('personNumber', () => {
  it('shows the member number, or an E-number for accounts that are not members', () => {
    expect(personNumber(anna)).toBe('m7001');
    expect(personNumber(bar)).toBe('E40');
  });

  it('never shows the SudoSOS id of a member without a member number', () => {
    expect(personNumber({ id: 31, type: 'MEMBER' })).toBe('');
  });
});

describe('takesManualAssignments', () => {
  it('is true only for custom roles the LDAP sync does not manage', () => {
    expect(takesManualAssignments({ systemDefault: false })).toBe(true);
    expect(takesManualAssignments({ systemDefault: false, ldapGroup: null })).toBe(true);
    expect(takesManualAssignments({ systemDefault: false, ldapGroup: 'Network' })).toBe(false);
    expect(takesManualAssignments({ systemDefault: true, ldapGroup: null })).toBe(false);
  });
});

describe('peoplePageCount', () => {
  it('counts pages of twenty and always has a first page', () => {
    expect([0, 1, 20, 21, 41].map(peoplePageCount)).toEqual([1, 1, 1, 2, 3]);
  });
});

describe('personChoices', () => {
  it('marks people who have the role and people the session may not assign', () => {
    const choices = personChoices(
      [anna, bar, { ...anna, id: 32 }],
      [{ id: 31 }],
      (userId) => userId !== 40,
    );
    expect(choices.map(({ id, obstacle }) => [id, obstacle])).toEqual([
      [31, 'has-role'],
      [40, 'out-of-scope'],
      [32, null],
    ]);
    expect(choices[1]).toMatchObject({ name: 'Bar', number: 'E40', active: false });
  });
});

describe('personSearchStatus', () => {
  const done = { data: {}, isFetching: false };
  const busy = { data: undefined, isFetching: true };
  const failed = { data: undefined, isFetching: false };

  it('needs both reads before it shows people', () => {
    expect(personSearchStatus('', [failed, failed])).toBe('idle');
    expect(personSearchStatus('anna', [done, busy])).toBe('loading');
    expect(personSearchStatus('anna', [failed, busy])).toBe('loading');
    expect(personSearchStatus('anna', [done, failed])).toBe('error');
    expect(personSearchStatus('anna', [done, done])).toBe('ready');
  });

  it('keeps found people on screen while it checks again', () => {
    expect(personSearchStatus('anna', [{ data: {}, isFetching: true }, done])).toBe('ready');
  });
});

describe('personChangeError', () => {
  it.each([
    ['USER_NOT_FOUND', 'changed-concurrently'],
    ['ROLE_NOT_FOUND', 'changed-concurrently'],
    ['ROLE_MANAGEMENT_LOCKOUT', 'management-lockout'],
    ['ROLE_ESCALATION', 'escalation'],
    ['VALIDATION_ERROR', 'failed'],
    ['DUPLICATE_ROLE_NAME', 'failed'],
  ])('maps %s to %s', (code, expected) => {
    expect(personChangeError(new ApiError(400, 'no', { code, message: 'no' }))).toBe(expected);
  });
});
