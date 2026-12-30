import type { ApiKeyResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  apiKeyChanges,
  apiKeyFields,
  apiKeyFormSchema,
  apiKeyFormValues,
  closesKey,
  EMPTY_API_KEY_FORM,
  isApiKeyNameTaken,
  rollErrorKey,
  saveErrorKey,
} from './key-form.pure';

const TODAY = '2026-12-26';
const READ_INVOICES = { entity: 'Invoice', action: 'get', attributes: ['*'] };
const READ_TRANSFERS = { entity: 'Transfer', action: 'get', attributes: ['*'] };

const REPORTING: ApiKeyResponse = {
  id: 91,
  name: 'Reporting',
  prefix: 'sudosos_a1B2c3',
  createdBy: { id: 7, firstName: 'Sam', lastName: 'Admin' },
  createdAt: '2026-12-01T10:00:00.000Z',
  expiresOn: '2027-03-01',
  active: true,
  expired: false,
  lastUsedAt: null,
  revision: 3,
  scopes: [READ_INVOICES, READ_TRANSFERS],
};

function problems(values: unknown) {
  return apiKeyFormSchema.safeParse(values).error?.issues.map(({ message }) => message);
}

describe('apiKeyFormSchema', () => {
  it('needs a name of at most 64 characters and a scope', () => {
    expect(problems(EMPTY_API_KEY_FORM)).toEqual(['nameRequired', 'scopesRequired']);
    const valid = { ...EMPTY_API_KEY_FORM, name: 'a'.repeat(64), scopes: [READ_INVOICES] };
    expect(problems(valid)).toBeUndefined();
    expect(problems({ ...valid, name: 'a'.repeat(65) })).toEqual(['nameTooLong']);
    expect(problems({ ...valid, name: '   ' })).toEqual(['nameRequired']);
  });
});

describe('apiKeyChanges', () => {
  const values = apiKeyFormValues(REPORTING);

  it('finds nothing to save in an untouched form', () => {
    expect(apiKeyChanges(REPORTING, apiKeyFields(values, TODAY))).toEqual({});
    const reordered = { ...values, name: ' Reporting ', scopes: [READ_TRANSFERS, READ_INVOICES] };
    expect(apiKeyChanges(REPORTING, apiKeyFields(reordered, TODAY))).toEqual({});
  });

  it('sends only what changed', () => {
    const renamed = { ...values, name: 'Reports' };
    expect(apiKeyChanges(REPORTING, apiKeyFields(renamed, TODAY))).toEqual({ name: 'Reports' });
    const forever = { ...values, expiry: { choice: 'never' as const, date: '' } };
    expect(apiKeyChanges(REPORTING, apiKeyFields(forever, TODAY))).toEqual({ expiresOn: null });
    const narrower = { ...values, scopes: [READ_INVOICES] };
    expect(apiKeyChanges(REPORTING, apiKeyFields(narrower, TODAY))).toEqual({
      scopes: [READ_INVOICES],
    });
  });
});

describe('isApiKeyNameTaken', () => {
  it('ignores capitals, spaces and the key itself', () => {
    expect(isApiKeyNameTaken([REPORTING], ' reporting ')).toBe(true);
    expect(isApiKeyNameTaken([REPORTING], 'Reporting', 91)).toBe(false);
    expect(isApiKeyNameTaken([REPORTING], 'Reports')).toBe(false);
  });
});

describe('errors', () => {
  it('uses other words when rolling, because the old key may be gone', () => {
    expect(saveErrorKey('failed')).toBe('errors.failed');
    expect(rollErrorKey('failed')).toBe('roll.unconfirmed');
    expect(rollErrorKey('escalation')).toBe('roll.needsScopes');
    expect(rollErrorKey('changed')).toBe('roll.changed');
    expect(rollErrorKey('not-found')).toBe('errors.notFound');
  });

  it('offers no second try once the key is gone or expired', () => {
    expect(closesKey('not-found')).toBe(true);
    expect(closesKey('expired')).toBe(true);
    expect(closesKey('failed')).toBe(false);
    expect(closesKey(null)).toBe(false);
  });
});
