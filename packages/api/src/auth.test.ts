import { MutationCache, MutationObserver, QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  emitInvalidToken,
  onInvalidToken,
  rejectedToken,
  shouldLogoutOnInvalidToken,
} from './auth-events';
import {
  pingQueryOptions,
  resolveAcceptTosFailure,
  shouldRefreshQrStatus,
  signInLocally,
  signInWithGewisLdap,
  signInWithGewisweb,
  TermsVersionChangedError,
  toGewiswebPublicToken,
  useAcceptTermsOfService,
  useConfirmQrSession,
  useGewisLdapLogin,
  useGewiswebPublicToken,
  useLatestTermsOfService,
  useLocalLogin,
  usePing,
  useQrSessionStatus,
  useRequestPasswordReset,
  useResetPasswordWithToken,
} from './domains/auth';
import * as sdk from './generated/sdk.gen';
import type { AuthenticationResponse } from './generated/types.gen';
import { ApiError, toApiError, unwrap } from './http';
import { createSudososQueryClient, shouldRetryQuery } from './query-client';
import { restoreSession } from './restore-session';
import { MaintenanceModeError } from './session';
import { isSessionScopedQuery } from './session-queries';
import {
  ANONYMOUS_SESSION,
  flattenPermissions,
  hydrateSessionIfCurrent,
  mayKeepSessionDuringMaintenance,
  readStoredSession,
  sessionFromAuthResponse,
  sessionFromToken,
  sessionStatus,
  shouldHydrateSession,
} from './session-state';
import { shouldApplyRotatedToken } from './token';

function toBase64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = toBase64Url(JSON.stringify({ alg: 'none', typ: 'JWT' }));
  const body = toBase64Url(JSON.stringify(payload));
  return `${header}.${body}.sig`;
}

const exp = () => Math.floor(Date.now() / 1000) + 3600;

function authResponse(overrides: Partial<AuthenticationResponse> = {}): AuthenticationResponse {
  return {
    token: makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' }),
    user: {
      id: 7,
      firstName: 'Ada',
      lastName: 'Lovelace',
      active: false,
      type: 'LOCAL_USER',
      email: 'ada@sudosos.nl',
      deleted: false,
      ofAge: true,
      canGoIntoDebt: false,
    } as AuthenticationResponse['user'],
    roles: [],
    organs: [],
    acceptedToS: 'ACCEPTED',
    rolesWithPermissions: [
      {
        id: 1,
        name: 'User',
        systemDefault: true,
        permissions: [
          {
            entity: 'Balance',
            actions: [{ action: 'get', relations: [{ relation: 'own', attributes: ['*'] }] }],
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('session status', () => {
  it('is anonymous without a token', () => {
    expect(sessionStatus({ token: null, acceptedToS: null })).toBe('anonymous');
  });

  it('is pre-tos until the ToS is accepted or not required', () => {
    expect(sessionStatus({ token: 't', acceptedToS: 'NOT_ACCEPTED' })).toBe('pre-tos');
    expect(sessionStatus({ token: 't', acceptedToS: null })).toBe('pre-tos');
    expect(sessionStatus({ token: 't', acceptedToS: 'ACCEPTED' })).toBe('authenticated');
    expect(sessionStatus({ token: 't', acceptedToS: 'NOT_REQUIRED' })).toBe('authenticated');
  });
});

describe('session from responses and tokens', () => {
  it('keeps active: false users and flattens their permissions', () => {
    const session = sessionFromAuthResponse(authResponse());
    expect(session.user?.active).toBe(false);
    expect(session.hydrated).toBe(true);
    expect(session.permissions).toEqual([
      { action: 'get', relation: 'own', resource: 'Balance', attributes: ['*'] },
    ]);
    expect(sessionStatus(session)).toBe('authenticated');
  });

  it('reads the top-level acceptedToS of the body, not the token', () => {
    const session = sessionFromAuthResponse(
      authResponse({
        token: makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' }),
        acceptedToS: 'NOT_ACCEPTED',
      }),
    );
    expect(session.acceptedToS).toBe('NOT_ACCEPTED');
  });

  it('reads overrideMaintenance from the token claims', () => {
    const token = makeFakeJwt({ exp: exp(), user: { id: 7 }, overrideMaintenance: true });
    expect(sessionFromAuthResponse(authResponse({ token })).overrideMaintenance).toBe(true);
  });

  it('restores identity and ToS status from claims after a reload, without permissions', () => {
    const token = makeFakeJwt({
      exp: exp(),
      user: { id: 3, firstName: 'Grace', active: false },
      acceptedToS: 'NOT_ACCEPTED',
    });
    const session = sessionFromToken(token);
    expect(session.user).toMatchObject({ id: 3, firstName: 'Grace', active: false });
    expect(session.acceptedToS).toBe('NOT_ACCEPTED');
    expect(session.permissions).toEqual([]);
    expect(session.hydrated).toBe(false);
  });

  it('ignores unknown ToS values', () => {
    const token = makeFakeJwt({ exp: exp(), user: { id: 3 }, acceptedToS: 'MAYBE' });
    expect(sessionFromToken(token).acceptedToS).toBeNull();
  });

  it('flattens every role, entity, action and relation', () => {
    const permissions = flattenPermissions([
      {
        id: 1,
        name: 'A',
        systemDefault: false,
        permissions: [
          {
            entity: 'User',
            actions: [
              {
                action: 'get',
                relations: [
                  { relation: 'own', attributes: ['*'] },
                  { relation: 'organ', attributes: ['email'] },
                ],
              },
            ],
          },
        ],
      },
      { id: 2, name: 'B', systemDefault: false, permissions: [] },
    ]);
    expect(permissions).toHaveLength(2);
  });
});

describe('maintenance', () => {
  it('only keeps sessions that override maintenance while it is on', () => {
    expect(mayKeepSessionDuringMaintenance(false, { overrideMaintenance: false })).toBe(true);
    expect(mayKeepSessionDuringMaintenance(true, { overrideMaintenance: false })).toBe(false);
    expect(mayKeepSessionDuringMaintenance(true, { overrideMaintenance: true })).toBe(true);
  });
});

describe('Set-Authorization rotation guard', () => {
  const current = makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' });

  it('applies a re-signed copy of the stored token', () => {
    const rotated = makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    expect(shouldApplyRotatedToken(current, rotated)).toBe(true);
  });

  it('refuses a token after logout', () => {
    const rotated = makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    expect(shouldApplyRotatedToken(null, rotated)).toBe(false);
  });

  it('refuses a token for another user', () => {
    const rotated = makeFakeJwt({ exp: exp() + 60, user: { id: 8 }, acceptedToS: 'ACCEPTED' });
    expect(shouldApplyRotatedToken(current, rotated)).toBe(false);
  });

  it('refuses a late response that would undo an accepted ToS', () => {
    const stale = makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'NOT_ACCEPTED' });
    expect(shouldApplyRotatedToken(current, stale)).toBe(false);
  });

  it('refuses a lesser token over a full one', () => {
    const lesser = makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED', posId: 2 });
    expect(shouldApplyRotatedToken(current, lesser)).toBe(false);
  });

  it('refuses a rotation that is not newer than the stored token', () => {
    const older = makeFakeJwt({ exp: exp() - 60, user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    expect(shouldApplyRotatedToken(current, older)).toBe(false);
  });

  it('refuses malformed headers and non-numeric exp claims', () => {
    expect(shouldApplyRotatedToken(current, 'not-a-jwt')).toBe(false);
    const stringExp = makeFakeJwt({
      exp: String(exp() + 60),
      user: { id: 7 },
      acceptedToS: 'ACCEPTED',
    });
    const missingExp = makeFakeJwt({ user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    expect(shouldApplyRotatedToken(current, stringExp)).toBe(false);
    expect(shouldApplyRotatedToken(current, missingExp)).toBe(false);
    expect(shouldApplyRotatedToken(missingExp, makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED' }))).toBe(
      false,
    );
  });
});

describe('invalid token events', () => {
  let unsubscribe: (() => void) | undefined;
  afterEach(() => unsubscribe?.());

  const stored = (token: string, expiresInSeconds: number) => ({
    token,
    expires: String(Math.floor(Date.now() / 1000) + expiresInSeconds),
  });

  it('rejects the sent token on the token middleware 403 only', () => {
    const base = { sentToken: 'sent', storedToken: stored('sent', 3600) };
    expect(rejectedToken({ ...base, status: 403, body: 'Invalid token supplied.' })).toBe('sent');
    expect(rejectedToken({ ...base, status: 403, body: '{"message":"Forbidden"}' })).toBeNull();
    expect(rejectedToken({ ...base, status: 500, body: 'Invalid token supplied.' })).toBeNull();
  });

  it('rejects the stored token on a 401 once it has expired', () => {
    expect(
      rejectedToken({ status: 401, body: '', sentToken: null, storedToken: stored('old', -60) }),
    ).toBe('old');
    expect(
      rejectedToken({ status: 401, body: '', sentToken: null, storedToken: stored('ok', 3600) }),
    ).toBeNull();
    expect(rejectedToken({ status: 401, body: '', sentToken: null, storedToken: null })).toBeNull();
  });

  it('notifies subscribers with the rejected token until they unsubscribe', () => {
    const seen: (string | null)[] = [];
    unsubscribe = onInvalidToken((token) => seen.push(token));
    emitInvalidToken('first');
    emitInvalidToken(null);
    unsubscribe();
    emitInvalidToken('second');
    expect(seen).toEqual(['first', null]);
  });

  it('decides when an invalid-token event should sign out, including cross-tab logout', () => {
    expect(
      shouldLogoutOnInvalidToken({ rejected: 'tok', storedToken: 'tok', activeToken: 'tok' }),
    ).toBe(true);
    expect(
      shouldLogoutOnInvalidToken({ rejected: 'old', storedToken: 'new', activeToken: 'new' }),
    ).toBe(false);
    // Cross-tab logout: storage was cleared by another tab while React still holds a token.
    expect(
      shouldLogoutOnInvalidToken({ rejected: null, storedToken: null, activeToken: 'tok' }),
    ).toBe(true);
    // Already anonymous: a 401 must not trigger a spurious logout.
    expect(
      shouldLogoutOnInvalidToken({ rejected: null, storedToken: null, activeToken: null }),
    ).toBe(false);
    // Another login succeeded before the late 401 arrived.
    expect(
      shouldLogoutOnInvalidToken({ rejected: null, storedToken: 'new', activeToken: 'new' }),
    ).toBe(false);
    // Revoked token after another tab already cleared storage.
    expect(
      shouldLogoutOnInvalidToken({ rejected: 'old', storedToken: null, activeToken: 'old' }),
    ).toBe(true);
  });
});

describe('QR confirm status refresh', () => {
  it('refreshes QR status only on 400 (no longer pending)', () => {
    expect(shouldRefreshQrStatus(new ApiError(400, 'Session is not pending.'))).toBe(true);
    expect(shouldRefreshQrStatus(new ApiError(503, 'Maintenance'))).toBe(false);
    expect(shouldRefreshQrStatus(new ApiError(0, 'Network'))).toBe(false);
    expect(shouldRefreshQrStatus(new ApiError(410, 'Expired'))).toBe(false);
    expect(shouldRefreshQrStatus(new ApiError(404, 'Not found'))).toBe(false);
    expect(shouldRefreshQrStatus(new Error('boom'))).toBe(false);
  });
});

describe('session hydration and corrupt storage recovery', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function installMemoryStorage(options?: { failOnSet?: boolean }) {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (options?.failOnSet) throw new Error('QuotaExceededError');
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    };
    vi.stubGlobal('localStorage', storage);
    return store;
  }

  it('re-hydrates unhydrated sessions once maintenance does not block them', () => {
    expect(
      shouldHydrateSession({
        token: null,
        hydrated: false,
        maintenanceMode: false,
        overrideMaintenance: false,
      }),
    ).toBe(false);
    expect(
      shouldHydrateSession({
        token: 'tok',
        hydrated: true,
        maintenanceMode: false,
        overrideMaintenance: false,
      }),
    ).toBe(false);
    expect(
      shouldHydrateSession({
        token: 'tok',
        hydrated: false,
        maintenanceMode: false,
        overrideMaintenance: false,
      }),
    ).toBe(true);
    expect(
      shouldHydrateSession({
        token: 'tok',
        hydrated: false,
        maintenanceMode: true,
        overrideMaintenance: false,
      }),
    ).toBe(false);
    expect(
      shouldHydrateSession({
        token: 'tok',
        hydrated: false,
        maintenanceMode: true,
        overrideMaintenance: true,
      }),
    ).toBe(true);
  });

  it('clears a corrupt JWT from storage in readStoredSession', () => {
    const store = installMemoryStorage();
    store.set('jwt_token', JSON.stringify({ token: 'not-a-jwt', expires: String(exp()) }));
    expect(readStoredSession('jwt_token')).toBe(ANONYMOUS_SESSION);
    expect(store.has('jwt_token')).toBe(false);
  });

  it('clears a corrupt JWT in restoreSession without calling refreshToken', async () => {
    const store = installMemoryStorage();
    store.set('jwt_token', JSON.stringify({ token: 'not-a-jwt', expires: String(exp()) }));
    const refreshSpy = vi.spyOn(sdk, 'refreshToken');
    const result = await restoreSession({ queryClient: createSudososQueryClient() });
    expect(result).toBeNull();
    expect(store.has('jwt_token')).toBe(false);
    expect(refreshSpy).not.toHaveBeenCalled();
  });

  it('returns null gracefully when setTokenInStorage fails during restoreSession', async () => {
    const store = installMemoryStorage({ failOnSet: true });
    const valid = makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    store.set('jwt_token', JSON.stringify({ token: valid, expires: String(exp()) }));
    vi.spyOn(sdk, 'refreshToken').mockResolvedValue({
      data: authResponse(),
      error: undefined,
      request: new Request('http://localhost/api/v1/authentication/refreshToken'),
      response: new Response(null, { status: 200 }),
    });
    const result = await restoreSession({ queryClient: createSudososQueryClient() });
    expect(result).toBeNull();
  });

  it('does not clobber a newer setSession when an in-flight hydration refresh resolves late', async () => {
    let generation = 0;
    let currentSession = sessionFromToken(
      makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'NOT_ACCEPTED' }),
    );
    const apply = vi.fn((response: AuthenticationResponse) => {
      generation += 1;
      currentSession = sessionFromAuthResponse(response);
    });

    let finishStaleRefresh!: (response: AuthenticationResponse) => void;
    const staleHydration = hydrateSessionIfCurrent({
      getGeneration: () => generation,
      isCancelled: () => false,
      hasStoredToken: () => true,
      refresh: () =>
        new Promise<AuthenticationResponse>((resolve) => {
          finishStaleRefresh = resolve;
        }),
      apply,
    });

    // User accepts ToS (same user id 7) while the hydration refresh is still in flight.
    const accepted = authResponse({
      token: makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED' }),
      acceptedToS: 'ACCEPTED',
    });
    apply(accepted);
    expect(currentSession.acceptedToS).toBe('ACCEPTED');
    expect(apply).toHaveBeenCalledTimes(1);

    // Stale hydration resolves with NOT_ACCEPTED for the same user id; it must be ignored.
    const staleNotAccepted = authResponse({
      token: makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'NOT_ACCEPTED' }),
      acceptedToS: 'NOT_ACCEPTED',
    });
    finishStaleRefresh(staleNotAccepted);
    await staleHydration;

    expect(apply).toHaveBeenCalledTimes(1);
    expect(currentSession.acceptedToS).toBe('ACCEPTED');
  });

  it('applies hydration when generation is unchanged, and skips when cancelled or logged out', async () => {
    const fresh = authResponse();
    const applyOk = vi.fn();
    await hydrateSessionIfCurrent({
      getGeneration: () => 0,
      isCancelled: () => false,
      hasStoredToken: () => true,
      refresh: () => Promise.resolve(fresh),
      apply: applyOk,
    });
    expect(applyOk).toHaveBeenCalledWith(fresh);

    const applyCancelled = vi.fn();
    await hydrateSessionIfCurrent({
      getGeneration: () => 0,
      isCancelled: () => true,
      hasStoredToken: () => true,
      refresh: () => Promise.resolve(fresh),
      apply: applyCancelled,
    });
    expect(applyCancelled).not.toHaveBeenCalled();

    const applyLoggedOut = vi.fn();
    await hydrateSessionIfCurrent({
      getGeneration: () => 0,
      isCancelled: () => false,
      hasStoredToken: () => false,
      refresh: () => Promise.resolve(fresh),
      apply: applyLoggedOut,
    });
    expect(applyLoggedOut).not.toHaveBeenCalled();
  });
});

describe('accepting the ToS', () => {
  it('refreshes when the 400 was a retry of an accepted version', () => {
    expect(resolveAcceptTosFailure({ status: 'ACCEPTED', currentVersion: '1.0' }, '1.0')).toBe(
      'refresh',
    );
    expect(
      resolveAcceptTosFailure({ status: 'NOT_REQUIRED', currentVersion: '1.0' }, '1.0'),
    ).toBe('refresh');
  });

  it('re-prompts when a newer version replaced the one shown', () => {
    expect(
      resolveAcceptTosFailure({ status: 'NOT_ACCEPTED', currentVersion: '2.0' }, '1.0'),
    ).toBe('version-changed');
  });

  it('fails otherwise', () => {
    expect(
      resolveAcceptTosFailure({ status: 'NOT_ACCEPTED', currentVersion: '1.0' }, '1.0'),
    ).toBe('error');
  });
});

describe('unwrap', () => {
  it('returns data of a successful response', async () => {
    await expect(
      unwrap(Promise.resolve({ data: { ok: 1 }, response: new Response(null, { status: 200 }) })),
    ).resolves.toEqual({ ok: 1 });
  });

  it('throws an ApiError with the status and backend message', async () => {
    const result = unwrap(
      Promise.resolve({
        error: { message: 'Invalid credentials.' },
        response: new Response(null, { status: 403 }),
      }),
    );
    await expect(result).rejects.toBeInstanceOf(ApiError);
    await expect(result).rejects.toMatchObject({ status: 403, message: 'Invalid credentials.' });
  });

  it('uses status 0 when the request never reached the server', async () => {
    await expect(unwrap(Promise.resolve({ error: new TypeError('fetch failed') }))).rejects.toMatchObject(
      { status: 0 },
    );
  });
});

describe('toApiError', () => {
  it('keeps an ApiError and wraps anything else with the response status', () => {
    const existing = new ApiError(400, 'Bad');
    expect(toApiError(existing, undefined)).toBe(existing);
    expect(toApiError('Token expired.', new Response(null, { status: 403 }))).toMatchObject({
      status: 403,
      message: 'Token expired.',
    });
  });
});

describe('GEWIS Web public token and callback sign-in', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('only accepts a non-empty string', () => {
    expect(toGewiswebPublicToken('sudosos-app')).toBe('sudosos-app');
    // `res.json(undefined)` sends an empty body, which the generated client parses as `{}`.
    expect(toGewiswebPublicToken({})).toBeNull();
    expect(toGewiswebPublicToken('')).toBeNull();
    expect(toGewiswebPublicToken(undefined)).toBeNull();
  });

  it('invalidates /ping when POST /authentication/gewisweb returns 503', async () => {
    const queryClient = createSudososQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    vi.spyOn(sdk, 'gewisWebAuthentication').mockResolvedValue({
      data: undefined,
      error: 'SudoSOS is in maintenance mode.',
      request: new Request('http://localhost/api/v1/authentication/gewisweb', { method: 'POST' }),
      response: new Response(null, { status: 503 }),
    });
    const enterSession = vi.fn();

    await expect(
      signInWithGewisweb({ enterSession }, { token: 't', nonce: 'n' }, queryClient),
    ).rejects.toMatchObject({ status: 503 });
    expect(enterSession).not.toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: pingQueryOptions().queryKey });
  });

  it('does not invalidate /ping on non-503 GEWIS Web failures', async () => {
    const queryClient = createSudososQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    vi.spyOn(sdk, 'gewisWebAuthentication').mockResolvedValue({
      data: undefined,
      error: { message: 'Invalid credentials.' },
      request: new Request('http://localhost/api/v1/authentication/gewisweb', { method: 'POST' }),
      response: new Response(null, { status: 403 }),
    });
    const enterSession = vi.fn();

    await expect(
      signInWithGewisweb({ enterSession }, { token: 't', nonce: 'n' }, queryClient),
    ).rejects.toMatchObject({ status: 403 });
    expect(invalidateSpy).not.toHaveBeenCalled();
  });
});

describe('auth hook error typing and login mutation lifecycle', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('types all auth query and mutation hook errors cleanly as ApiError unions', () => {
    expectTypeOf<ReturnType<typeof usePing>['error']>().toEqualTypeOf<ApiError | null>();
    expectTypeOf<ReturnType<typeof useLatestTermsOfService>['error']>().toEqualTypeOf<
      ApiError | null
    >();
    expectTypeOf<ReturnType<typeof useGewiswebPublicToken>['error']>().toEqualTypeOf<
      ApiError | null
    >();
    expectTypeOf<ReturnType<typeof useQrSessionStatus>['error']>().toEqualTypeOf<ApiError | null>();
    expectTypeOf<ReturnType<typeof useLocalLogin>['error']>().toEqualTypeOf<
      ApiError | MaintenanceModeError | null
    >();
    expectTypeOf<ReturnType<typeof useGewisLdapLogin>['error']>().toEqualTypeOf<
      ApiError | MaintenanceModeError | null
    >();
    expectTypeOf<ReturnType<typeof useAcceptTermsOfService>['error']>().toEqualTypeOf<
      ApiError | TermsVersionChangedError | null
    >();
    expectTypeOf<ReturnType<typeof useRequestPasswordReset>['error']>().toEqualTypeOf<
      ApiError | null
    >();
    expectTypeOf<ReturnType<typeof useResetPasswordWithToken>['error']>().toEqualTypeOf<
      ApiError | null
    >();
    expectTypeOf<ReturnType<typeof useConfirmQrSession>['error']>().toEqualTypeOf<
      ApiError | null
    >();
  });

  it('rejects local and LDAP login mutations cleanly with MaintenanceModeError before onSuccess fires', async () => {
    const onCacheSuccess = vi.fn();
    const onCacheError = vi.fn();
    const queryClient = new QueryClient({
      mutationCache: new MutationCache({ onSuccess: onCacheSuccess, onError: onCacheError }),
    });
    vi.spyOn(sdk, 'localAuthentication').mockResolvedValue({
      data: authResponse(),
      error: undefined,
      request: new Request('http://localhost/api/v1/authentication/local', { method: 'POST' }),
      response: new Response(null, { status: 200 }),
    });
    vi.spyOn(sdk, 'gewisLdapAuthentication').mockResolvedValue({
      data: authResponse(),
      error: undefined,
      request: new Request('http://localhost/api/v1/authentication/GEWIS/LDAP', { method: 'POST' }),
      response: new Response(null, { status: 200 }),
    });
    const enterSession = vi.fn(() => Promise.reject(new MaintenanceModeError()));

    const localObserver = new MutationObserver(queryClient, {
      mutationFn: ({ body }: { body: { accountMail: string; password: string } }) =>
        signInLocally({ enterSession }, body),
    });
    await expect(
      localObserver.mutate({ body: { accountMail: 'a@b.nl', password: 'secret' } }),
    ).rejects.toBeInstanceOf(MaintenanceModeError);
    expect(onCacheSuccess).not.toHaveBeenCalled();
    expect(onCacheError).toHaveBeenCalledTimes(1);
    expect(onCacheError.mock.calls[0]?.[0]).toBeInstanceOf(MaintenanceModeError);

    const ldapObserver = new MutationObserver(queryClient, {
      mutationFn: ({ body }: { body: { accountName: string; password: string } }) =>
        signInWithGewisLdap({ enterSession }, body),
    });
    await expect(
      ldapObserver.mutate({ body: { accountName: 'ada', password: 'secret' } }),
    ).rejects.toBeInstanceOf(MaintenanceModeError);
    expect(onCacheSuccess).not.toHaveBeenCalled();
    expect(onCacheError).toHaveBeenCalledTimes(2);
  });
});

describe('session-scoped queries', () => {
  it('keeps public configuration and drops everything else on a session change', () => {
    expect(isSessionScopedQuery([{ _id: 'ping', baseUrl: '/api/v1' }])).toBe(false);
    expect(isSessionScopedQuery([{ _id: 'getLatestTermsOfService' }])).toBe(false);
    expect(isSessionScopedQuery([{ _id: 'getGewisWebPublic' }])).toBe(false);
    expect(isSessionScopedQuery([{ _id: 'getBalances' }])).toBe(true);
    expect(isSessionScopedQuery(['balances', 7])).toBe(true);
  });
});

describe('query retries', () => {
  it('retries network and server errors, but not 4xx or maintenance', () => {
    expect(shouldRetryQuery(0, new ApiError(0, 'Network'))).toBe(true);
    expect(shouldRetryQuery(0, new ApiError(500, 'Server'))).toBe(true);
    expect(shouldRetryQuery(2, new ApiError(500, 'Server'))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError(404, 'Not found'))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError(503, 'Maintenance'))).toBe(false);
  });
});
