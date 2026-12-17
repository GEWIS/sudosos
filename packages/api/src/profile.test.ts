import { describe, expect, it } from 'vitest';
import {
  changePinOptions,
  emailPreferencesOptions,
  isNoCardLinked,
  pickEmailPreferences,
  preferencesQuery,
  setEmailPreferenceOptions,
  unlinkCardOptions,
} from './domains/profile';
import {
  getAllUserNotificationPreferencesQueryKey,
  getIndividualUserQueryKey,
} from './generated/@tanstack/react-query.gen';
import { ApiError } from './http';
import { createSudososQueryClient } from './query-client';

const row = (id: number, type: string, channel = 'EMAIL', isMandatory = false) => ({
  id,
  type,
  channel,
  isMandatory,
  enabled: false,
});

describe('pickEmailPreferences', () => {
  it('ignores HelloWorld, mandatory rows and non-EMAIL channels', () => {
    const picked = pickEmailPreferences([
      row(1, 'HelloWorld'),
      row(2, 'TransactionNotificationSelf', 'EMAIL', true),
      row(3, 'TransactionNotificationSelf', 'PUSH'),
      row(4, 'TransactionNotificationSelf'),
      row(5, 'TransactionNotificationChargedByOther'),
      row(6, 'UserDebtNotification', 'EMAIL', true),
    ]);
    expect(picked.own?.id).toBe(4);
    expect(picked.chargedByOther?.id).toBe(5);
  });

  it('returns undefined for a missing type', () => {
    expect(pickEmailPreferences([row(1, 'TransactionNotificationSelf')]).chargedByOther).toBeUndefined();
    expect(pickEmailPreferences()).toEqual({ own: undefined, chargedByOther: undefined });
  });
});

describe('emailPreferencesOptions', () => {
  it('reads the own preferences by user id and picks the optional email rows', () => {
    const options = emailPreferencesOptions(7);
    expect(options.queryKey).toEqual(getAllUserNotificationPreferencesQueryKey({ query: preferencesQuery(7) }));
    expect(options.enabled).toBe(true);
    expect(options.select({ records: [row(4, 'TransactionNotificationSelf'), row(1, 'HelloWorld')] }).own?.id).toBe(4);
  });

  it('can be turned off, so a hidden Emails card sends no request', () => {
    expect(emailPreferencesOptions(7, false).enabled).toBe(false);
  });
});

describe('profile writes', () => {
  const userKey = getIndividualUserQueryKey({ path: { id: 7 } });
  const otherUserKey = getIndividualUserQueryKey({ path: { id: 8 } });
  const prefsKey = getAllUserNotificationPreferencesQueryKey({ query: preferencesQuery(7) });

  function seeded() {
    const client = createSudososQueryClient();
    for (const key of [userKey, otherUserKey, prefsKey]) client.setQueryData(key, {});
    return client;
  }

  it('changing the PIN invalidates the user and never retries', async () => {
    const client = seeded();
    const options = changePinOptions(client, 7);
    expect(options.retry).toBe(false);
    await options.onSuccess();
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherUserKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(prefsKey)?.isInvalidated).toBe(false);
  });

  it('unlinking a card invalidates the user', async () => {
    const client = seeded();
    await unlinkCardOptions(client, 7).onSuccess();
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherUserKey)?.isInvalidated).toBe(false);
  });

  it('setting an email preference invalidates the preferences', async () => {
    const client = seeded();
    await setEmailPreferenceOptions(client, 7).onSuccess();
    expect(client.getQueryState(prefsKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(false);
  });
});

describe('isNoCardLinked', () => {
  it('matches only the no-saved-card 403', () => {
    expect(isNoCardLinked(new ApiError(403, 'No saved nfc'))).toBe(true);
    expect(isNoCardLinked(new ApiError(403, 'Forbidden'))).toBe(false);
    expect(isNoCardLinked(new ApiError(500, 'No saved nfc'))).toBe(false);
    expect(isNoCardLinked(new Error('No saved nfc'))).toBe(false);
  });
});
