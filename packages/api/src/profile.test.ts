import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  changeEmailOptions,
  changePasswordOptions,
  changePinOptions,
  emailPreferencesOptions,
  exportUserDataOptions,
  isNoCardLinked,
  pickEmailPreferences,
  preferencesQuery,
  refreshSessionClaims,
  setConsentOptions,
  setEmailPreferenceOptions,
  unlinkCardOptions,
} from './domains/profile';
import {
  getAllUserNotificationPreferencesQueryKey,
  getIndividualUserQueryKey,
} from './generated/@tanstack/react-query.gen';
import * as sdk from './generated/sdk.gen';
import type { AuthenticationResponse } from './generated/types.gen';
import { ApiError } from './http';
import { createSudososQueryClient } from './query-client';
import { sessionFromAuthResponse } from './session-state';
import { getTokenFromStorage, setTokenInStorage } from './token';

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

  it('changing the password invalidates the user, never retries and is never parked offline', async () => {
    const client = seeded();
    const options = changePasswordOptions(client, 7);
    expect(options.retry).toBe(false);
    expect(options.networkMode).toBe('always');
    await options.onSuccess();
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherUserKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(prefsKey)?.isInvalidated).toBe(false);
  });

  it('setting consent invalidates the user, never retries and is never parked offline', async () => {
    const client = seeded();
    const session = { updateSessionClaims: vi.fn() };
    const options = setConsentOptions(client, session, 7);
    expect(options.retry).toBe(false);
    expect(options.networkMode).toBe('always');
    await options.onSuccess();
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherUserKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(prefsKey)?.isInvalidated).toBe(false);
  });

  it('changing the email invalidates the user, never retries and is never parked offline', async () => {
    const client = seeded();
    const options = changeEmailOptions(client, { updateSessionClaims: vi.fn() }, 7);
    expect(options.retry).toBe(false);
    expect(options.networkMode).toBe('always');
    await options.onSuccess();
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherUserKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(prefsKey)?.isInvalidated).toBe(false);
  });

  it('setting an email preference invalidates the preferences', async () => {
    const client = seeded();
    await setEmailPreferenceOptions(client, 7).onSuccess();
    expect(client.getQueryState(prefsKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(false);
  });

  it('exporting user data requests GET /users/:id/export, never retries, and throws ApiError on failure', async () => {
    const payload = { exportedAt: '2026-12-20T10:00:00.000Z', user: { id: 7 } };
    const exportSpy = vi.spyOn(sdk, 'getUserDataExport').mockResolvedValueOnce({
      data: payload,
      error: undefined,
      request: new Request('http://localhost/api/v1/users/7/export'),
      response: new Response(null, { status: 200 }),
    } as never);
    try {
      const options = exportUserDataOptions(7);
      expect(options.retry).toBe(false);
      expect(options.networkMode).toBe('always');
      expect(await options.mutationFn()).toEqual(payload);
      expect(exportSpy).toHaveBeenCalledWith({ path: { id: 7 } });

      exportSpy.mockResolvedValueOnce({
        data: undefined,
        error: { code: 'INVALID_USER_TYPE', message: 'Data export is not available for users of type INVOICE.' },
        request: new Request('http://localhost/api/v1/users/7/export'),
        response: new Response(null, { status: 400 }),
      } as never);
      await expect(options.mutationFn()).rejects.toMatchObject({
        status: 400,
        message: 'Data export is not available for users of type INVOICE.',
      });
    } finally {
      exportSpy.mockRestore();
    }
  });
});

describe('isNoCardLinked', () => {
  it('matches only the NO_SAVED_NFC 403 error code', () => {
    expect(isNoCardLinked(new ApiError(403, 'No saved NFC.', { code: 'NO_SAVED_NFC' }))).toBe(true);
    expect(isNoCardLinked(new ApiError(403, 'Forbidden', { code: 'FORBIDDEN' }))).toBe(false);
    expect(isNoCardLinked(new ApiError(403, 'No saved NFC.'))).toBe(false);
    expect(isNoCardLinked(new ApiError(500, 'No saved NFC.', { code: 'NO_SAVED_NFC' }))).toBe(false);
    expect(isNoCardLinked(new Error('No saved NFC.'))).toBe(false);
  });
});

describe('refreshSessionClaims', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const exp = () => Math.floor(Date.now() / 1000) + 3600;
  const jwt = (payload: Record<string, unknown>) =>
    ['{"alg":"none"}', JSON.stringify(payload)]
      .map((part) => btoa(part).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''))
      .concat('sig')
      .join('.');

  function installStorage() {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  }

  const fresh: AuthenticationResponse = {
    token: jwt({ exp: exp() + 60, user: { id: 7, extensiveDataProcessing: false }, acceptedToS: 'ACCEPTED' }),
    user: { id: 7, firstName: 'Ada', lastName: 'Lovelace', active: true, type: 'MEMBER', extensiveDataProcessing: false },
    roles: [],
    organs: [],
    organBranding: [],
    acceptedToS: 'ACCEPTED',
    rolesWithPermissions: [],
  } as unknown as AuthenticationResponse;

  function refreshAnswers(response: Response, onCall?: () => void) {
    return vi.spyOn(sdk, 'refreshToken').mockImplementation(async (options) => {
      onCall?.();
      return {
        data: response.ok ? fresh : undefined,
        error: response.ok
          ? undefined
          : { code: 'INVALID_TOKEN', message: 'Invalid token supplied.' },
        request: new Request('http://localhost/api/v1/authentication/refresh-token', { headers: options?.headers as HeadersInit }),
        response,
      } as never;
    });
  }

  it('refreshes with the stored token and applies the new claims for the same user', async () => {
    installStorage();
    const current = jwt({ exp: exp(), user: { id: 7, extensiveDataProcessing: true }, acceptedToS: 'ACCEPTED' });
    setTokenInStorage(current);
    const refresh = refreshAnswers(new Response(null, { status: 200 }));
    const updateSessionClaims = vi.fn((response: AuthenticationResponse) => sessionFromAuthResponse(response));

    const state = await refreshSessionClaims({ updateSessionClaims });

    expect(refresh).toHaveBeenCalledWith({ headers: { Authorization: `Bearer ${current}` } });
    expect(updateSessionClaims).toHaveBeenCalledExactlyOnceWith(fresh);
    expect(state?.user?.extensiveDataProcessing).toBe(false);
  });

  it.each([
    ['consent', setConsentOptions],
    ['email', changeEmailOptions],
  ])('runs after a saved %s change, once the user is invalidated', async (_change, optionsFor) => {
    installStorage();
    setTokenInStorage(jwt({ exp: exp(), user: { id: 7, extensiveDataProcessing: true }, acceptedToS: 'ACCEPTED' }));
    const client = createSudososQueryClient();
    const userKey = getIndividualUserQueryKey({ path: { id: 7 } });
    client.setQueryData(userKey, {});
    const order: string[] = [];
    refreshAnswers(new Response(null, { status: 200 }), () =>
      order.push(client.getQueryState(userKey)?.isInvalidated ? 'refresh after invalidate' : 'refresh first'),
    );
    const updateSessionClaims = vi.fn((response: AuthenticationResponse) => sessionFromAuthResponse(response));

    await optionsFor(client, { updateSessionClaims }, 7).onSuccess();

    expect(order).toEqual(['refresh after invalidate']);
    expect(updateSessionClaims).toHaveBeenCalledExactlyOnceWith(fresh);
  });

  it('sends nothing without a stored token', async () => {
    installStorage();
    const refresh = refreshAnswers(new Response(null, { status: 200 }));
    const updateSessionClaims = vi.fn();
    expect(await refreshSessionClaims({ updateSessionClaims })).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
    expect(updateSessionClaims).not.toHaveBeenCalled();
  });

  it('keeps the saved consent when the refresh fails, so the save does not read as failed', async () => {
    installStorage();
    setTokenInStorage(jwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' }));
    refreshAnswers(new Response(null, { status: 500 }));
    const updateSessionClaims = vi.fn();
    expect(await refreshSessionClaims({ updateSessionClaims })).toBeNull();
    expect(updateSessionClaims).not.toHaveBeenCalled();
  });

  it('drops a refresh that another sign-in overtook', async () => {
    installStorage();
    setTokenInStorage(jwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' }));
    const other = jwt({ exp: exp() + 30, user: { id: 8 }, acceptedToS: 'ACCEPTED' });
    refreshAnswers(new Response(null, { status: 200 }), () => setTokenInStorage(other));
    const updateSessionClaims = vi.fn();
    expect(await refreshSessionClaims({ updateSessionClaims })).toBeNull();
    expect(updateSessionClaims).not.toHaveBeenCalled();
    expect(getTokenFromStorage()?.token).toBe(other);
  });
});
