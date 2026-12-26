import { MutationCache, MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  emitInvalidToken,
  onInvalidToken,
  onSessionClaimsChanged,
  onTokenRotated,
  registerSessionBridge,
  rejectedToken,
  resolveRequestToken,
  shouldLogoutOnInvalidToken,
} from './auth-events';
import { activeOrgans } from './backoffice-access';
import {
  acceptTermsOfService,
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
import { configureApiClient } from './client-setup';
import * as sdk from './generated/sdk.gen';
import type { AuthenticationResponse } from './generated/types.gen';
import { ApiError, applyRotatedTokenHeader, toApiError, unwrap } from './http';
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
  reconcileSessionWithStorage,
  resolveHydrationStatus,
  sessionFromAuthResponse,
  sessionFromToken,
  sessionStatus,
  shouldHydrateSession,
  shouldLogoutClearStorage,
  syncSessionWithStorage,
  type SessionState,
} from './session-state';
import {
  getTokenFromStorage,
  hasSameSessionClaims,
  rotationChangesSessionClaims,
  setTokenInStorage,
  shouldApplyRotatedToken,
} from './token';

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
    organs: [],
    organBranding: [],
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
      organs: [
        { id: 10, firstName: 'BAC', lastName: 'GEWIS', active: true, deleted: false, type: 'ORGAN' },
        { id: 11, firstName: 'OldComm', active: false, deleted: true, type: 'ORGAN' },
      ],
      acceptedToS: 'NOT_ACCEPTED',
    });
    const session = sessionFromToken(token);
    expect(session.user).toMatchObject({ id: 3, firstName: 'Grace', active: false });
    expect(session.organs).toEqual([
      {
        id: 10,
        firstName: 'BAC',
        lastName: 'GEWIS',
        nickname: undefined,
        active: true,
        deleted: false,
        type: 'ORGAN',
      },
      {
        id: 11,
        firstName: 'OldComm',
        lastName: undefined,
        nickname: undefined,
        active: false,
        deleted: true,
        type: 'ORGAN',
      },
    ]);
    expect(activeOrgans(session.organs)).toEqual([
      {
        id: 10,
        firstName: 'BAC',
        lastName: 'GEWIS',
        nickname: undefined,
        active: true,
        deleted: false,
        type: 'ORGAN',
      },
    ]);
    expect(session.acceptedToS).toBe('NOT_ACCEPTED');
    expect(session.permissions).toEqual([]);
    expect(session.hydrated).toBe(false);
    expect(ANONYMOUS_SESSION.organs).toEqual([]);
  });

  it('hydrates organs from AuthenticationResponse and defaults missing token organs to empty', () => {
    const tokenWithoutOrgans = makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    expect(sessionFromToken(tokenWithoutOrgans).organs).toEqual([]);

    const hydrated = sessionFromAuthResponse(
      authResponse({
        token: tokenWithoutOrgans,
        organs: [
          {
            id: 21,
            firstName: 'BAC',
            lastName: 'Commissie',
            nickname: 'bac',
            active: true,
            deleted: false,
            type: 'ORGAN',
            canGoIntoDebt: false,
          },
          {
            id: 22,
            firstName: 'Archived',
            lastName: 'Commissie',
            active: false,
            deleted: true,
            type: 'ORGAN',
            canGoIntoDebt: false,
          },
        ],
      }),
    );
    expect(hydrated.organs).toEqual([
      {
        id: 21,
        firstName: 'BAC',
        lastName: 'Commissie',
        nickname: 'bac',
        active: true,
        deleted: false,
        type: 'ORGAN',
      },
      {
        id: 22,
        firstName: 'Archived',
        lastName: 'Commissie',
        nickname: undefined,
        active: false,
        deleted: true,
        type: 'ORGAN',
      },
    ]);
    expect(activeOrgans(hydrated.organs).map((organ) => organ.id)).toEqual([21]);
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

  it('flags a newer token for the same session whose roles, organs or ToS changed', () => {
    const roleAdded = makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED', roles: ['Treasurer'] });
    const organAdded = makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED', organs: [{ id: 3 }] });
    const tosReset = makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'NOT_ACCEPTED' });
    for (const rotated of [roleAdded, organAdded, tosReset]) {
      expect(rotationChangesSessionClaims(current, rotated)).toBe(true);
      expect(shouldApplyRotatedToken(current, rotated)).toBe(false);
    }
  });

  it('does not flag same claims, another user, another till session, an older token or a logged-out tab', () => {
    const sameClaims = makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    const otherUser = makeFakeJwt({ exp: exp() + 60, user: { id: 8 }, acceptedToS: 'ACCEPTED', roles: ['Treasurer'] });
    const lesser = makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED', roles: ['Treasurer'], posId: 2 });
    const older = makeFakeJwt({ exp: exp() - 60, user: { id: 7 }, acceptedToS: 'ACCEPTED', roles: ['Treasurer'] });
    expect(rotationChangesSessionClaims(current, sameClaims)).toBe(false);
    expect(rotationChangesSessionClaims(current, otherUser)).toBe(false);
    expect(rotationChangesSessionClaims(current, lesser)).toBe(false);
    expect(rotationChangesSessionClaims(current, older)).toBe(false);
    expect(rotationChangesSessionClaims(null, sameClaims)).toBe(false);
    expect(rotationChangesSessionClaims(current, 'not-a-jwt')).toBe(false);
  });
});

describe('invalid token events', () => {
  let unsubscribe: (() => void) | undefined;
  afterEach(() => unsubscribe?.());

  const stored = (token: string, expiresInSeconds: number) => ({
    token,
    expires: String(Math.floor(Date.now() / 1000) + expiresInSeconds),
  });

  it('rejects the sent token on the token middleware 401 only', () => {
    const base = { sentToken: 'sent', storedToken: stored('sent', 3600) };
    const invalidTokenBody = JSON.stringify({
      code: 'INVALID_TOKEN',
      message: 'Invalid token supplied.',
    });
    expect(rejectedToken({ ...base, status: 401, body: invalidTokenBody })).toBe('sent');
    expect(
      rejectedToken({ ...base, status: 401, body: '{"code":"INVALID_CREDENTIALS"}' }),
    ).toBeNull();
    expect(rejectedToken({ ...base, status: 401, body: '{"message":"Unauthorized"}' })).toBeNull();
    expect(rejectedToken({ ...base, status: 401, body: 'Invalid token supplied.' })).toBeNull();
    expect(rejectedToken({ ...base, status: 403, body: invalidTokenBody })).toBeNull();
    expect(rejectedToken({ ...base, status: 500, body: invalidTokenBody })).toBeNull();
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
    expect(
      shouldLogoutOnInvalidToken({ rejected: null, storedToken: null, activeToken: 'tok' }),
    ).toBe(true);
    expect(
      shouldLogoutOnInvalidToken({ rejected: null, storedToken: null, activeToken: null }),
    ).toBe(false);
    expect(
      shouldLogoutOnInvalidToken({ rejected: null, storedToken: 'new', activeToken: 'new' }),
    ).toBe(false);
    expect(
      shouldLogoutOnInvalidToken({ rejected: 'old', storedToken: null, activeToken: 'old' }),
    ).toBe(true);
  });
});

describe('QR confirm status refresh', () => {
  it('refreshes QR status only on 409 (no longer pending)', () => {
    expect(shouldRefreshQrStatus(new ApiError(409, 'Session is not pending.'))).toBe(true);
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

  it.each(['accept', 'refresh', 'none'])('follows only the POST rotation (replacement: %s)', async (replaceAt) => {
    installMemoryStorage();
    configureApiClient({ baseUrl: 'http://localhost/api/v1' });
    const claims = { user: { id: 7 }, acceptedToS: 'NOT_ACCEPTED' };
    const original = makeFakeJwt({ ...claims, exp: exp() });
    const replacement = makeFakeJwt({ ...claims, exp: exp() + 30 });
    const rotated = makeFakeJwt({ ...claims, exp: exp() + 60 });
    const fresh = authResponse();
    setTokenInStorage(original);
    const sent: (string | null)[] = [];
    vi.stubGlobal('fetch', async (request: Request) => {
      sent.push(request.headers.get('Authorization'));
      if (request.url.endsWith('/users/accept-tos')) {
        if (replaceAt === 'accept') setTokenInStorage(replacement);
        return new Response(null, { status: 204, headers: { 'Set-Authorization': rotated } });
      }
      if (replaceAt === 'refresh') setTokenInStorage(replacement);
      return Response.json(fresh);
    });
    const setSession = vi.fn(sessionFromAuthResponse);
    const result = await acceptTermsOfService(
      { ...sessionFromToken(original), setSession },
      { version: '1.0', extensiveDataProcessing: false },
    );
    if (replaceAt === 'none') {
      expect(setSession).toHaveBeenCalledExactlyOnceWith(fresh);
      expect(result?.token).toBe(fresh.token);
    } else {
      expect(setSession).not.toHaveBeenCalled();
      expect(result).toBeNull();
      expect(getTokenFromStorage()?.token).toBe(replacement);
    }
    const expected = [`Bearer ${original}`];
    if (replaceAt !== 'accept') expected.push(`Bearer ${rotated}`);
    expect(sent).toEqual(expected);
  });

  it('can retry after acceptance rotated the token but refresh failed', async () => {
    installMemoryStorage();
    configureApiClient({ baseUrl: 'http://localhost/api/v1' });
    const claims = { user: { id: 7 }, acceptedToS: 'NOT_ACCEPTED' };
    const original = makeFakeJwt({ ...claims, exp: exp() });
    const rotated = makeFakeJwt({ ...claims, exp: exp() + 60 });
    setTokenInStorage(original);
    const session = { ...sessionFromToken(original), setSession: vi.fn(sessionFromAuthResponse) };
    const body = { version: '1.0', extensiveDataProcessing: false };
    const fresh = authResponse();
    const accepted = new Response(null, { status: 204, headers: { 'Set-Authorization': rotated } });
    const request = vi.fn()
      .mockResolvedValueOnce(accepted)
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ status: 'ACCEPTED', currentVersion: '1.0' }))
      .mockResolvedValueOnce(Response.json(fresh));
    vi.stubGlobal('fetch', request);
    await expect(acceptTermsOfService(session, body)).rejects.toMatchObject({ status: 503 });
    await acceptTermsOfService(session, body);
    expect(session.setSession).toHaveBeenCalledExactlyOnceWith(fresh);
  });

  it('handles structured ALREADY_ACCEPTED and NOT_CURRENT_VERSION codes from acceptTos', async () => {
    installMemoryStorage();
    configureApiClient({ baseUrl: 'http://localhost/api/v1' });
    const token = makeFakeJwt({ user: { id: 7 }, acceptedToS: 'NOT_ACCEPTED', exp: exp() });
    setTokenInStorage(token);
    const session = { ...sessionFromToken(token), setSession: vi.fn(sessionFromAuthResponse) };
    const body = { version: '1.0', extensiveDataProcessing: false };
    const fresh = authResponse();

    const already = vi.fn()
      .mockResolvedValueOnce(
        Response.json(
          { code: 'ALREADY_ACCEPTED', message: 'Already accepted this version of the ToS.' },
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(Response.json(fresh));
    vi.stubGlobal('fetch', already);
    await acceptTermsOfService(session, body);
    expect(already).toHaveBeenCalledTimes(2);
    expect(session.setSession).toHaveBeenCalledExactlyOnceWith(fresh);

    setTokenInStorage(token);
    const stale = vi.fn()
      .mockResolvedValueOnce(
        Response.json(
          { code: 'NOT_CURRENT_VERSION', message: 'Given version is not the current TOS version.' },
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(Response.json({ status: 'NOT_ACCEPTED', currentVersion: '2.0' }));
    vi.stubGlobal('fetch', stale);
    await expect(acceptTermsOfService(session, body)).rejects.toThrow(TermsVersionChangedError);
  });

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

  it.each([200, 401, 403])('ignores a boot %i after a replacement login', async (status) => {
    installMemoryStorage();
    const original = authResponse().token;
    const replacement = makeFakeJwt({ exp: exp() + 30, user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    const rotated = makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    setTokenInStorage(original);
    vi.stubGlobal('fetch', async (request: Request) => {
      expect(request.headers.get('Authorization')).toBe(`Bearer ${original}`);
      setTokenInStorage(replacement);
      return Response.json(
        status === 200
          ? authResponse()
          : { code: 'INVALID_TOKEN', message: 'Invalid token supplied.' },
        {
          status,
          headers: { 'Set-Authorization': rotated },
        },
      );
    });

    const result = await restoreSession({
      baseUrl: 'http://localhost/api/v1',
      queryClient: createSudososQueryClient(),
    });
    expect(result).toBeNull();
    expect(getTokenFromStorage()?.token).toBe(replacement);
  });

  it('stores the fresh boot body even when the same response rotates the old claims', async () => {
    installMemoryStorage();
    const oldClaims = { user: { id: 7 }, acceptedToS: 'NOT_ACCEPTED' };
    setTokenInStorage(makeFakeJwt({ ...oldClaims, exp: exp() }));
    const fresh = authResponse();
    const rotated = makeFakeJwt({ ...oldClaims, exp: exp() + 60 });
    vi.stubGlobal('fetch', async () =>
      Response.json(fresh, { headers: { 'Set-Authorization': rotated } }),
    );

    const result = await restoreSession({
      baseUrl: 'http://localhost/api/v1',
      queryClient: createSudososQueryClient(),
    });
    expect(result).toEqual(fresh);
    expect(getTokenFromStorage()?.token).toBe(fresh.token);
  });

  it('returns null gracefully when setTokenInStorage fails during restoreSession', async () => {
    const store = installMemoryStorage({ failOnSet: true });
    const valid = makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    store.set('jwt_token', JSON.stringify({ token: valid, expires: String(exp()) }));
    vi.spyOn(sdk, 'refreshToken').mockResolvedValue({
      data: authResponse(),
      error: undefined,
      request: new Request('http://localhost/api/v1/authentication/refresh-token'),
      response: new Response(null, { status: 200 }),
    });
    const result = await restoreSession({ queryClient: createSudososQueryClient() });
    expect(result).toBeNull();
  });

  it('does not clobber a newer setSession when an in-flight hydration refresh resolves late', async () => {
    let generation = 0;
    installMemoryStorage();
    const token = makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'NOT_ACCEPTED' });
    setTokenInStorage(token);
    let currentSession = sessionFromToken(token);
    const apply = vi.fn((response: AuthenticationResponse) => {
      generation += 1;
      currentSession = sessionFromAuthResponse(response);
    });

    let finishStaleRefresh!: (response: AuthenticationResponse) => void;
    const staleHydration = hydrateSessionIfCurrent({
      getGeneration: () => generation,
      isCancelled: () => false,
      token,
      refresh: () =>
        new Promise<AuthenticationResponse>((resolve) => {
          finishStaleRefresh = resolve;
        }),
      apply,
    });

    const accepted = authResponse({
      token: makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED' }),
      acceptedToS: 'ACCEPTED',
    });
    apply(accepted);
    expect(currentSession.acceptedToS).toBe('ACCEPTED');
    expect(apply).toHaveBeenCalledTimes(1);

    const staleNotAccepted = authResponse({
      token: makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'NOT_ACCEPTED' }),
      acceptedToS: 'NOT_ACCEPTED',
    });
    finishStaleRefresh(staleNotAccepted);
    await staleHydration;

    expect(apply).toHaveBeenCalledTimes(1);
    expect(currentSession.acceptedToS).toBe('ACCEPTED');
  });

  it('discards a hydration retry if another tab replaces the token mid-request', async () => {
    installMemoryStorage();
    const token = authResponse().token;
    setTokenInStorage(token);
    const apply = vi.fn();
    const result = await hydrateSessionIfCurrent({
      getGeneration: () => 0,
      isCancelled: () => false,
      token,
      refresh: async () => {
        setTokenInStorage(makeFakeJwt({ exp: exp(), user: { id: 8 } }));
        return authResponse();
      },
      apply,
    });
    expect(apply).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  it('applies hydration when generation is unchanged, and skips when cancelled or logged out', async () => {
    const fresh = authResponse();
    const store = installMemoryStorage();
    setTokenInStorage(fresh.token);
    const applyOk = vi.fn();
    await hydrateSessionIfCurrent({
      getGeneration: () => 0,
      isCancelled: () => false,
      token: fresh.token,
      refresh: () => Promise.resolve(fresh),
      apply: applyOk,
    });
    expect(applyOk).toHaveBeenCalledWith(fresh);

    const applyCancelled = vi.fn();
    await hydrateSessionIfCurrent({
      getGeneration: () => 0,
      isCancelled: () => true,
      token: fresh.token,
      refresh: () => Promise.resolve(fresh),
      apply: applyCancelled,
    });
    expect(applyCancelled).not.toHaveBeenCalled();

    store.delete('jwt_token');
    const applyLoggedOut = vi.fn();
    await hydrateSessionIfCurrent({
      getGeneration: () => 0,
      isCancelled: () => false,
      token: fresh.token,
      refresh: () => Promise.resolve(fresh),
      apply: applyLoggedOut,
    });
    expect(applyLoggedOut).not.toHaveBeenCalled();
  });
});

describe('accepting the ToS', () => {
  it('refreshes when the 409 was a retry of an accepted version', () => {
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
        response: new Response(null, { status: 401 }),
      }),
    );
    await expect(result).rejects.toBeInstanceOf(ApiError);
    await expect(result).rejects.toMatchObject({ status: 401, message: 'Invalid credentials.' });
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
    expect(toApiError('Token expired.', new Response(null, { status: 401 }))).toMatchObject({
      status: 401,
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
    expect(toGewiswebPublicToken({})).toBeNull();
    expect(toGewiswebPublicToken('')).toBeNull();
    expect(toGewiswebPublicToken(undefined)).toBeNull();
  });

  it('invalidates /ping when POST /authentication/gewisweb returns 503', async () => {
    configureApiClient({ baseUrl: 'http://localhost/api/v1' });
    const queryClient = createSudososQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            code: 'MAINTENANCE_MODE',
            message: 'Service is in maintenance mode. Please try again later.',
          },
          { status: 503 },
        ),
      ),
    );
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
      error: { code: 'INVALID_CREDENTIALS', message: 'Invalid credentials.' },
      request: new Request('http://localhost/api/v1/authentication/gewisweb', { method: 'POST' }),
      response: new Response(null, { status: 401 }),
    });
    const enterSession = vi.fn();

    await expect(
      signInWithGewisweb({ enterSession }, { token: 't', nonce: 'n' }, queryClient),
    ).rejects.toMatchObject({ status: 401 });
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
      request: new Request('http://localhost/api/v1/authentication/gewis/ldap', { method: 'POST' }),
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
    expect(isSessionScopedQuery([{ _id: 'getServiceMessage' }])).toBe(false);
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

describe('maintenance probes', () => {
  it('rechecks ping on other query and mutation 503s, never on its own 503', async () => {
    const client = createSudososQueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const unavailable = new ApiError(503, 'Unavailable');
    const fail = () => Promise.reject(unavailable);
    const { queryKey } = pingQueryOptions();
    await expect(client.fetchQuery({ queryKey, queryFn: fail })).rejects.toBe(unavailable);
    expect(invalidate).not.toHaveBeenCalled();
    await expect(client.fetchQuery({ queryKey: ['other'], queryFn: fail })).rejects.toBe(unavailable);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey });
    invalidate.mockClear();
    const mutation = new MutationObserver(client, { mutationFn: fail });
    await expect(mutation.mutate(undefined)).rejects.toBe(unavailable);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey });
  });
});

describe('cross-tab session sync', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function installSpyStorage() {
    const store = new Map<string, string>();
    const removeItem = vi.fn((key: string) => {
      store.delete(key);
    });
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem,
    };
    vi.stubGlobal('localStorage', storage);
    return { store, removeItem };
  }

  function createHarness(initial: SessionState) {
    const queryClient = createSudososQueryClient();
    queryClient.setQueryData(pingQueryOptions().queryKey, { maintenanceMode: false });
    queryClient.setQueryData(['balances', initial.user?.id ?? 0], { amount: 1234 });
    let state = initial;
    let generation = 0;
    const transitions: SessionState[] = [];
    const onSessionChange = vi.fn();
    const clearSessionQueries = () => {
      queryClient.removeQueries({ predicate: (q) => isSessionScopedQuery(q.queryKey) });
    };
    const sync = () =>
      syncSessionWithStorage({
        getSession: () => state,
        applyState: (next) => {
          state = next;
          transitions.push(next);
        },
        bumpGeneration: () => {
          generation += 1;
        },
        clearSessionQueries,
        onSessionChange,
      });
    return {
      queryClient,
      getState: () => state,
      setState: (next: SessionState) => {
        state = next;
      },
      getGeneration: () => generation,
      transitions,
      onSessionChange,
      sync,
    };
  }

  it('clears state and private cache on cross-tab logout without touching storage again', () => {
    const { store, removeItem } = installSpyStorage();
    const alpha = authResponse();
    setTokenInStorage(alpha.token);
    const harness = createHarness(sessionFromAuthResponse(alpha));

    store.delete('jwt_token');
    const action = harness.sync();

    expect(action).toEqual({ type: 'logout' });
    expect(harness.getState()).toBe(ANONYMOUS_SESSION);
    expect(harness.getGeneration()).toBe(1);
    expect(harness.queryClient.getQueryData(['balances', 7])).toBeUndefined();
    expect(harness.queryClient.getQueryData(pingQueryOptions().queryKey)).toEqual({
      maintenanceMode: false,
    });
    expect(harness.onSessionChange).toHaveBeenCalledExactlyOnceWith(ANONYMOUS_SESSION);
    expect(removeItem).not.toHaveBeenCalled();
  });

  it('switches user, wipes private cache, re-hydrates permissions, and re-runs onSessionChange on account switch', async () => {
    installSpyStorage();
    const alphaToken = makeFakeJwt({
      exp: exp(),
      user: { id: 7, firstName: 'Alpha', lastName: 'One' },
      acceptedToS: 'ACCEPTED',
    });
    const alpha = authResponse({ token: alphaToken });
    setTokenInStorage(alphaToken);
    const harness = createHarness(sessionFromAuthResponse(alpha));

    let finishAlphaRefresh!: (res: AuthenticationResponse) => void;
    const staleAlphaHydration = hydrateSessionIfCurrent({
      getGeneration: harness.getGeneration,
      isCancelled: () => false,
      token: alphaToken,
      refresh: () =>
        new Promise<AuthenticationResponse>((resolve) => {
          finishAlphaRefresh = resolve;
        }),
      apply: vi.fn(),
    });

    const bravoToken = makeFakeJwt({
      exp: exp() + 30,
      user: { id: 8, firstName: 'Bravo', lastName: 'Two' },
      acceptedToS: 'ACCEPTED',
    });
    setTokenInStorage(bravoToken);

    const action = harness.sync();

    expect(action.type).toBe('replace');
    expect(harness.transitions.map((s) => s.user?.id ?? null)).toEqual([null, 8]);
    expect(harness.getGeneration()).toBe(1);
    expect(harness.getState()).toMatchObject({
      token: bravoToken,
      user: { id: 8, firstName: 'Bravo', lastName: 'Two' },
      permissions: [],
      acceptedToS: 'ACCEPTED',
      hydrated: false,
    });
    expect(harness.queryClient.getQueryData(['balances', 7])).toBeUndefined();
    expect(harness.queryClient.getQueryData(pingQueryOptions().queryKey)).toEqual({
      maintenanceMode: false,
    });
    expect(harness.onSessionChange).toHaveBeenCalledExactlyOnceWith(harness.getState());

    finishAlphaRefresh(alpha);
    expect(await staleAlphaHydration).toBeNull();

    expect(
      shouldHydrateSession({
        token: harness.getState().token,
        hydrated: harness.getState().hydrated,
        maintenanceMode: false,
        overrideMaintenance: harness.getState().overrideMaintenance,
      }),
    ).toBe(true);

    const bravoFresh = authResponse({
      token: makeFakeJwt({ exp: exp() + 60, user: { id: 8 }, acceptedToS: 'ACCEPTED' }),
      user: { ...alpha.user, id: 8, firstName: 'Bravo', lastName: 'Two' },
      rolesWithPermissions: [
        {
          id: 2,
          name: 'Treasurer',
          systemDefault: false,
          permissions: [
            {
              entity: 'Invoice',
              actions: [{ action: 'get', relations: [{ relation: 'organ', attributes: ['*'] }] }],
            },
          ],
        },
      ],
    });
    const hydrated = await hydrateSessionIfCurrent({
      getGeneration: harness.getGeneration,
      isCancelled: () => false,
      token: harness.getState().token,
      refresh: () => Promise.resolve(bravoFresh),
      apply: (response) => {
        setTokenInStorage(response.token);
        harness.setState(sessionFromAuthResponse(response));
      },
    });

    expect(hydrated).toEqual(bravoFresh);
    expect(harness.getState().hydrated).toBe(true);
    expect(harness.getState().user?.id).toBe(8);
    expect(harness.getState().permissions).toEqual([
      { action: 'get', relation: 'organ', resource: 'Invoice', attributes: ['*'] },
    ]);
  });

  it('transitions to pre-tos and calls onSessionChange when another tab switches to a pre-ToS user', () => {
    installSpyStorage();
    const alpha = authResponse();
    setTokenInStorage(alpha.token);
    const harness = createHarness(sessionFromAuthResponse(alpha));

    const preTosBravo = makeFakeJwt({
      exp: exp() + 30,
      user: { id: 9, firstName: 'Charlie' },
      acceptedToS: 'NOT_ACCEPTED',
    });
    setTokenInStorage(preTosBravo);

    const action = harness.sync();

    expect(action.type).toBe('replace');
    expect(sessionStatus(harness.getState())).toBe('pre-tos');
    expect(harness.getState().user?.id).toBe(9);
    expect(harness.getState().hydrated).toBe(false);
    expect(harness.queryClient.getQueryData(['balances', 7])).toBeUndefined();
    expect(harness.onSessionChange).toHaveBeenCalledExactlyOnceWith(harness.getState());
  });

  it('replaces session when ToS, maintenance override, or posId claims change for the same user', () => {
    const baseToken = makeFakeJwt({
      exp: exp(),
      user: { id: 7 },
      acceptedToS: 'NOT_ACCEPTED',
      overrideMaintenance: false,
    });
    const current = sessionFromAuthResponse(
      authResponse({ token: baseToken, acceptedToS: 'NOT_ACCEPTED' }),
    );

    const acceptedToken = makeFakeJwt({
      exp: exp() + 60,
      user: { id: 7 },
      acceptedToS: 'ACCEPTED',
      overrideMaintenance: false,
    });
    expect(reconcileSessionWithStorage(current, sessionFromToken(acceptedToken)).type).toBe(
      'replace',
    );

    const overrideToken = makeFakeJwt({
      exp: exp() + 60,
      user: { id: 7 },
      acceptedToS: 'NOT_ACCEPTED',
      overrideMaintenance: true,
    });
    expect(reconcileSessionWithStorage(current, sessionFromToken(overrideToken)).type).toBe(
      'replace',
    );

    const lesserToken = makeFakeJwt({
      exp: exp() + 60,
      user: { id: 7 },
      acceptedToS: 'NOT_ACCEPTED',
      overrideMaintenance: false,
      posId: 3,
    });
    expect(reconcileSessionWithStorage(current, sessionFromToken(lesserToken)).type).toBe(
      'replace',
    );
  });

  it('keeps permissions and private cache intact on cross-tab sliding rotation for the same user', () => {
    installSpyStorage();
    const originalToken = makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    const alpha = authResponse({ token: originalToken });
    setTokenInStorage(originalToken);
    const initial = sessionFromAuthResponse(alpha);
    const harness = createHarness(initial);

    const rotatedToken = makeFakeJwt({ exp: exp() + 120, user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    setTokenInStorage(rotatedToken);

    const action = harness.sync();

    expect(action.type).toBe('rotate');
    expect(harness.getState().token).toBe(rotatedToken);
    expect(harness.getState().hydrated).toBe(true);
    expect(harness.getState().permissions).toEqual(initial.permissions);
    expect(harness.getGeneration()).toBe(0);
    expect(harness.queryClient.getQueryData(['balances', 7])).toEqual({ amount: 1234 });
    expect(harness.onSessionChange).not.toHaveBeenCalled();
  });

  it('prevents a stale tab logout from wiping another user session in storage', () => {
    const alpha = sessionFromToken(makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' }));
    const alphaRotated = sessionFromToken(
      makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED' }),
    );
    const bravo = sessionFromToken(makeFakeJwt({ exp: exp() + 60, user: { id: 8 }, acceptedToS: 'ACCEPTED' }));

    expect(shouldLogoutClearStorage(alpha, alpha)).toBe(true);
    expect(shouldLogoutClearStorage(alpha, alphaRotated)).toBe(true);
    expect(shouldLogoutClearStorage(alpha, ANONYMOUS_SESSION)).toBe(true);
    expect(shouldLogoutClearStorage(alpha, bravo)).toBe(false);
    expect(shouldLogoutClearStorage(ANONYMOUS_SESSION, bravo)).toBe(false);
  });

  it('refuses to attach another user token to a stale tab request and schedules sync', async () => {
    installSpyStorage();
    const alphaToken = makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    const alphaRotated = makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    const bravoToken = makeFakeJwt({ exp: exp() + 60, user: { id: 8 }, acceptedToS: 'ACCEPTED' });

    let activeToken: string | null = alphaToken;
    const syncFromStorage = vi.fn();
    const unregister = registerSessionBridge('jwt_token', {
      getActiveToken: () => activeToken,
      syncFromStorage,
    });

    try {
      setTokenInStorage(alphaToken);
      expect(resolveRequestToken('jwt_token')).toBe(alphaToken);
      await Promise.resolve();
      expect(syncFromStorage).not.toHaveBeenCalled();

      setTokenInStorage(alphaRotated);
      expect(resolveRequestToken('jwt_token')).toBe(alphaRotated);
      await Promise.resolve();
      expect(syncFromStorage).toHaveBeenCalledTimes(1);

      syncFromStorage.mockClear();
      setTokenInStorage(bravoToken);
      expect(resolveRequestToken('jwt_token')).toBeNull();
      await Promise.resolve();
      expect(syncFromStorage).toHaveBeenCalledTimes(1);

      syncFromStorage.mockClear();
      activeToken = null;
      expect(resolveRequestToken('jwt_token')).toBeNull();
      await Promise.resolve();
      expect(syncFromStorage).toHaveBeenCalledTimes(1);
    } finally {
      unregister();
    }
  });

  it('notifies same-tab listeners when Set-Authorization rotates the stored token', () => {
    installSpyStorage();
    const original = makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    const rotated = makeFakeJwt({ exp: exp() + 60, user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    setTokenInStorage(original);

    const seen: Array<[string, string]> = [];
    const unsubscribe = onTokenRotated((key, token) => seen.push([key, token]));
    try {
      applyRotatedTokenHeader(new Headers({ 'Set-Authorization': rotated }), 'jwt_token');
      expect(seen).toEqual([['jwt_token', rotated]]);
      expect(getTokenFromStorage('jwt_token')?.token).toBe(rotated);
    } finally {
      unsubscribe();
    }
  });

  it('keeps the stored token and announces a claims change when Set-Authorization carries new roles', () => {
    installSpyStorage();
    const original = makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED', roles: ['User'] });
    const rotated = makeFakeJwt({
      exp: exp() + 60,
      user: { id: 7 },
      acceptedToS: 'ACCEPTED',
      roles: ['User', 'Treasurer'],
    });
    setTokenInStorage(original);

    const rotations: string[] = [];
    const changes: string[] = [];
    const stopRotations = onTokenRotated((_key, token) => rotations.push(token));
    const stopChanges = onSessionClaimsChanged((key) => changes.push(key));
    try {
      applyRotatedTokenHeader(new Headers({ 'Set-Authorization': rotated }), 'jwt_token');
      expect(rotations).toEqual([]);
      expect(changes).toEqual(['jwt_token']);
      expect(getTokenFromStorage('jwt_token')?.token).toBe(original);
    } finally {
      stopRotations();
      stopChanges();
    }
  });

  it('compares roles and organs in hasSameSessionClaims regardless of ordering', () => {
    const base = makeFakeJwt({
      exp: exp(),
      user: { id: 7 },
      acceptedToS: 'ACCEPTED',
      roles: ['User', 'Seller'],
      organs: [
        { id: 10, deleted: false },
        { id: 2, deleted: true },
      ],
    });
    const reordered = makeFakeJwt({
      exp: exp() + 60,
      user: { id: 7 },
      acceptedToS: 'ACCEPTED',
      roles: ['Seller', 'User'],
      organs: [{ id: 2, deleted: true }, { id: 10 }],
    });
    const roleAdded = makeFakeJwt({
      exp: exp() + 60,
      user: { id: 7 },
      acceptedToS: 'ACCEPTED',
      roles: ['User', 'Seller', 'Super admin'],
      organs: [
        { id: 10, deleted: false },
        { id: 2, deleted: true },
      ],
    });
    const roleChanged = makeFakeJwt({
      exp: exp() + 60,
      user: { id: 7 },
      acceptedToS: 'ACCEPTED',
      roles: ['User', 'SudoSOS - Audit'],
      organs: [
        { id: 10, deleted: false },
        { id: 2, deleted: true },
      ],
    });
    const organDeletedChanged = makeFakeJwt({
      exp: exp() + 60,
      user: { id: 7 },
      acceptedToS: 'ACCEPTED',
      roles: ['User', 'Seller'],
      organs: [
        { id: 10, deleted: true },
        { id: 2, deleted: true },
      ],
    });
    const organAdded = makeFakeJwt({
      exp: exp() + 60,
      user: { id: 7 },
      acceptedToS: 'ACCEPTED',
      roles: ['User', 'Seller'],
      organs: [
        { id: 10, deleted: false },
        { id: 2, deleted: true },
        { id: 30, deleted: false },
      ],
    });

    expect(hasSameSessionClaims(base, reordered)).toBe(true);
    expect(hasSameSessionClaims(base, roleAdded)).toBe(false);
    expect(hasSameSessionClaims(base, roleChanged)).toBe(false);
    expect(hasSameSessionClaims(base, organDeletedChanged)).toBe(false);
    expect(hasSameSessionClaims(base, organAdded)).toBe(false);

    const hydratedBase = sessionFromAuthResponse(authResponse({ token: base }));
    expect(reconcileSessionWithStorage(hydratedBase, sessionFromToken(reordered)).type).toBe(
      'rotate',
    );
    expect(reconcileSessionWithStorage(hydratedBase, sessionFromToken(roleAdded)).type).toBe(
      'replace',
    );
    expect(
      reconcileSessionWithStorage(hydratedBase, sessionFromToken(organDeletedChanged)).type,
    ).toBe('replace');
  });
});

describe('hydrationStatus and retryHydration lifecycle', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('maps session and query flags to idle, pending, error, and ready', () => {
    expect(
      resolveHydrationStatus({
        token: 'tok',
        hydrated: true,
        hydrateEnabled: false,
        isPending: false,
        isFetching: false,
        isError: false,
      }),
    ).toBe('ready');
    expect(
      resolveHydrationStatus({
        token: null,
        hydrated: false,
        hydrateEnabled: false,
        isPending: true,
        isFetching: false,
        isError: false,
      }),
    ).toBe('idle');
    expect(
      resolveHydrationStatus({
        token: 'tok',
        hydrated: false,
        hydrateEnabled: false,
        isPending: true,
        isFetching: false,
        isError: false,
      }),
    ).toBe('idle');
    expect(
      resolveHydrationStatus({
        token: 'tok',
        hydrated: false,
        hydrateEnabled: true,
        isPending: true,
        isFetching: true,
        isError: false,
      }),
    ).toBe('pending');
    expect(
      resolveHydrationStatus({
        token: 'tok',
        hydrated: false,
        hydrateEnabled: true,
        isPending: false,
        isFetching: false,
        isError: true,
      }),
    ).toBe('error');
    expect(
      resolveHydrationStatus({
        token: 'tok',
        hydrated: false,
        hydrateEnabled: true,
        isPending: false,
        isFetching: true,
        isError: true,
      }),
    ).toBe('pending');
    expect(
      resolveHydrationStatus({
        token: 'tok',
        hydrated: false,
        hydrateEnabled: true,
        isPending: false,
        isFetching: false,
        isError: false,
      }),
    ).toBe('idle');
  });

  it('transitions pending -> error -> pending -> ready via retryHydration while keeping the token intact', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });

    const initialToken = makeFakeJwt({ exp: exp(), user: { id: 7 }, acceptedToS: 'ACCEPTED' });
    setTokenInStorage(initialToken);
    let state = sessionFromToken(initialToken);
    let generation = 0;

    const freshResponse = authResponse({
      token: makeFakeJwt({ exp: exp() + 120, user: { id: 7 }, acceptedToS: 'ACCEPTED' }),
      organs: [
        {
          id: 50,
          firstName: 'BAC',
          lastName: 'GEWIS',
          active: true,
          deleted: false,
          type: 'ORGAN',
          canGoIntoDebt: false,
        },
      ],
    });

    let failFirst!: (error: Error) => void;
    let resolveSecond!: (response: AuthenticationResponse) => void;
    const refresh = vi
      .fn<(token: string) => Promise<AuthenticationResponse>>()
      .mockImplementationOnce(
        () =>
          new Promise<AuthenticationResponse>((_, reject) => {
            failFirst = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<AuthenticationResponse>((resolve) => {
            resolveSecond = resolve;
          }),
      );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 0 } },
    });

    const hydrateEnabled = () =>
      shouldHydrateSession({
        token: state.token,
        hydrated: state.hydrated,
        maintenanceMode: false,
        overrideMaintenance: state.overrideMaintenance,
      });

    const observer = new QueryObserver<AuthenticationResponse | null, Error>(queryClient, {
      queryKey: ['session', 'hydrate', state.token] as const,
      queryFn: ({ signal }) =>
        hydrateSessionIfCurrent({
          getGeneration: () => generation,
          isCancelled: () => signal.aborted,
          token: state.token,
          refresh,
          apply: (response) => {
            generation += 1;
            setTokenInStorage(response.token);
            state = sessionFromAuthResponse(response);
          },
        }),
      enabled: hydrateEnabled(),
    });

    const observedStatuses: string[] = [];
    const currentStatus = () => {
      const result = observer.getCurrentResult();
      return resolveHydrationStatus({
        token: state.token,
        hydrated: state.hydrated,
        hydrateEnabled: hydrateEnabled(),
        isPending: result.isPending,
        isFetching: result.isFetching,
        isError: result.isError,
      });
    };
    const recordStatus = () => {
      const next = currentStatus();
      if (observedStatuses[observedStatuses.length - 1] !== next) {
        observedStatuses.push(next);
      }
    };

    const unsubscribe = observer.subscribe(recordStatus);

    try {
      recordStatus();
      expect(currentStatus()).toBe('pending');
      expect(refresh).toHaveBeenCalledTimes(1);

      failFirst(new ApiError(500, 'Server error'));
      await vi.waitFor(() => {
        expect(currentStatus()).toBe('error');
      });
      expect(getTokenFromStorage()?.token).toBe(initialToken);
      expect(state.hydrated).toBe(false);

      const retryHydration = () => {
        void observer.refetch();
      };
      retryHydration();
      await vi.waitFor(() => {
        expect(currentStatus()).toBe('pending');
      });
      expect(refresh).toHaveBeenCalledTimes(2);
      expect(getTokenFromStorage()?.token).toBe(initialToken);

      resolveSecond(freshResponse);
      await vi.waitFor(() => {
        expect(currentStatus()).toBe('ready');
      });
      expect(state.hydrated).toBe(true);
      expect(state.organs).toHaveLength(1);
      expect(getTokenFromStorage()?.token).toBe(freshResponse.token);
      expect(observedStatuses).toEqual(['pending', 'error', 'pending', 'ready']);
    } finally {
      unsubscribe();
      queryClient.clear();
    }
  });
});
