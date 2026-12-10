import type { AuthenticationResponse, RoleWithPermissionsResponse } from './generated/types.gen';
import type { PermissionEntry } from './rbac';
import {
  clearTokenInStorage,
  decodeSudososToken,
  getTokenFromStorage,
  getValidToken,
  hasSameSessionClaims,
  isTokenExpired,
  type DecodedSudososToken,
  type TermsOfServiceStatus,
  type TokenKey,
} from './token';

export interface SessionUser {
  id: number;
  firstName?: string;
  lastName?: string;
  nickname?: string;
  email?: string;
  type?: string;
  active?: boolean;
  extensiveDataProcessing?: boolean;
}

export interface SessionState {
  token: string | null;
  user: SessionUser | null;
  permissions: readonly PermissionEntry[];
  /** `null` when signed out. */
  acceptedToS: TermsOfServiceStatus | null;
  overrideMaintenance: boolean;
  /**
   * Whether user and permissions come from an `AuthenticationResponse` in this tab. After a
   * reload only the JWT claims are known and permissions are empty until the session is refreshed.
   */
  hydrated: boolean;
}

/**
 * Which route tree the session may enter: `anonymous` (public only), `pre-tos` (only `/tos`) or
 * `authenticated`. `active: false` users are `authenticated`: the backend lets them sign in.
 */
export type SessionStatus = 'anonymous' | 'pre-tos' | 'authenticated';

export const ANONYMOUS_SESSION: SessionState = {
  token: null,
  user: null,
  permissions: [],
  acceptedToS: null,
  overrideMaintenance: false,
  hydrated: false,
};

const TOS_STATUSES: readonly TermsOfServiceStatus[] = ['ACCEPTED', 'NOT_ACCEPTED', 'NOT_REQUIRED'];

export function toTermsOfServiceStatus(value: unknown): TermsOfServiceStatus | null {
  return TOS_STATUSES.find((status) => status === value) ?? null;
}

export function sessionStatus(state: Pick<SessionState, 'token' | 'acceptedToS'>): SessionStatus {
  if (!state.token) return 'anonymous';
  // A token without a known ToS status is treated as not accepted: the backend 403s it anyway.
  if (state.acceptedToS !== 'ACCEPTED' && state.acceptedToS !== 'NOT_REQUIRED') return 'pre-tos';
  return 'authenticated';
}

/** Flatten `rolesWithPermissions` into `action:relation:resource:attributes` entries. */
export function flattenPermissions(
  roles: readonly RoleWithPermissionsResponse[],
): PermissionEntry[] {
  return roles.flatMap((role) =>
    role.permissions.flatMap((permission) =>
      permission.actions.flatMap((action) =>
        action.relations.map((relation) => ({
          action: action.action,
          relation: relation.relation,
          resource: permission.entity,
          attributes: relation.attributes,
        })),
      ),
    ),
  );
}

function userFromClaims(decoded: DecodedSudososToken): SessionUser | null {
  if (!decoded.user) return null;
  const { id, firstName, lastName, nickname, email, type, active, extensiveDataProcessing } =
    decoded.user;
  return { id, firstName, lastName, nickname, email, type, active, extensiveDataProcessing };
}

/** Session as far as the stored JWT's claims tell (after a reload, before a refresh). */
export function sessionFromToken(token: string): SessionState {
  const decoded = decodeSudososToken(token);
  return {
    token,
    user: userFromClaims(decoded),
    permissions: [],
    acceptedToS: toTermsOfServiceStatus(decoded.acceptedToS),
    overrideMaintenance: decoded.overrideMaintenance === true,
    hydrated: false,
  };
}

/**
 * Session from a login or refresh response. The body's top-level `acceptedToS` is authoritative;
 * `user.acceptedToS` is never set by the backend. `overrideMaintenance` only exists as a claim.
 */
export function sessionFromAuthResponse(response: AuthenticationResponse): SessionState {
  const decoded = decodeSudososToken(response.token);
  const { id, firstName, lastName, nickname, email, type, active, extensiveDataProcessing } =
    response.user;
  return {
    token: response.token,
    user: { id, firstName, lastName, nickname, email, type, active, extensiveDataProcessing },
    permissions: flattenPermissions(response.rolesWithPermissions),
    acceptedToS: toTermsOfServiceStatus(response.acceptedToS),
    overrideMaintenance: decoded.overrideMaintenance === true,
    hydrated: true,
  };
}

/** Session from storage, without React. Route guards use this so they never see a stale render. */
export function readStoredSession(tokenKey: TokenKey = 'jwt_token'): SessionState {
  const token = getValidToken(tokenKey);
  if (!token) return ANONYMOUS_SESSION;
  try {
    return sessionFromToken(token);
  } catch {
    clearTokenInStorage(tokenKey);
    return ANONYMOUS_SESSION;
  }
}

/** During maintenance only tokens with `overrideMaintenance` can do anything after signing in. */
export function mayKeepSessionDuringMaintenance(
  maintenanceMode: boolean,
  session: Pick<SessionState, 'overrideMaintenance'>,
): boolean {
  return !maintenanceMode || session.overrideMaintenance;
}

/**
 * Whether `SessionProvider` should call `GET /authentication/refreshToken` to hydrate permissions
 * for a stored token whose boot refresh failed (transient 503 or network outage).
 */
export function shouldHydrateSession(input: {
  token: string | null;
  hydrated: boolean;
  maintenanceMode: boolean;
  overrideMaintenance: boolean;
}): boolean {
  if (!input.token || input.hydrated) return false;
  return mayKeepSessionDuringMaintenance(input.maintenanceMode, input);
}

/**
 * Run `refresh()` for an unhydrated session and pass its response to `apply()` only if the
 * session generation did not advance, the request was not cancelled, and the same token is stored.
 * Prevents an in-flight hydration from clobbering a newer `setSession()` (for example ToS
 * acceptance) or resurrecting a session after `logout()`.
 */
export async function hydrateSessionIfCurrent(options: {
  getGeneration: () => number;
  isCancelled: () => boolean;
  token: string | null;
  tokenKey?: TokenKey;
  refresh: (token: string) => Promise<AuthenticationResponse>;
  apply: (response: AuthenticationResponse) => void;
}): Promise<AuthenticationResponse | null> {
  const { token, tokenKey } = options;
  if (!token || getValidToken(tokenKey) !== token) return null;
  const generation = options.getGeneration();
  const response = await options.refresh(token);
  if (
    options.isCancelled() ||
    options.getGeneration() !== generation ||
    getTokenFromStorage(tokenKey)?.token !== token
  ) {
    return null;
  }
  options.apply(response);
  return response;
}

export type StorageSyncAction =
  | { type: 'noop' }
  | { type: 'logout' }
  | { type: 'rotate'; next: SessionState }
  | { type: 'replace'; next: SessionState };

/**
 * Whether `stored` is a sliding rotation for the same hydrated user and security claims
 * (`user.id`, `acceptedToS`, `overrideMaintenance`, `posId`).
 */
export function isSameSessionRotation(current: SessionState, stored: SessionState): boolean {
  if (!current.token || !stored.token || !current.hydrated) return false;
  return (
    current.user?.id !== undefined &&
    current.user.id === stored.user?.id &&
    current.acceptedToS === stored.acceptedToS &&
    current.overrideMaintenance === stored.overrideMaintenance &&
    hasSameSessionClaims(current.token, stored.token)
  );
}

/**
 * Decide how a tab's React `SessionState` should reconcile with the session currently in storage.
 *
 * - `noop`: exact same token (or both anonymous).
 * - `logout`: storage has no valid token while this tab still holds a session.
 * - `rotate`: another tab rotated the token for the same hydrated user and claims; update `token`
 *   without wiping queries or forcing re-hydration.
 * - `replace`: another tab signed in, switched accounts, changed ToS/maintenance/POS claims, or
 *   this tab was unhydrated; drop session-scoped queries, re-hydrate permissions, and re-run
 *   route guards.
 */
export function reconcileSessionWithStorage(
  current: SessionState,
  stored: SessionState,
): StorageSyncAction {
  if (current.token === stored.token) {
    return { type: 'noop' };
  }
  if (!stored.token) {
    return { type: 'logout' };
  }
  if (isSameSessionRotation(current, stored)) {
    return { type: 'rotate', next: { ...current, token: stored.token } };
  }
  return { type: 'replace', next: stored };
}

/**
 * Whether `logout()` in a tab holding `active` may clear `tokenKey` in storage.
 *
 * Returns `false` when storage already holds a valid token for a different user (another tab
 * switched accounts before this tab processed the `storage` event) so signing out in a stale tab
 * cannot wipe the new user's session.
 */
export function shouldLogoutClearStorage(
  active: Pick<SessionState, 'token' | 'user'>,
  stored: Pick<SessionState, 'token' | 'user'>,
): boolean {
  if (stored.token === null) return true;
  if (stored.token === active.token) return true;
  return active.user?.id !== undefined && active.user.id === stored.user?.id;
}

export interface SyncSessionWithStorageOptions {
  tokenKey?: TokenKey;
  getSession: () => SessionState;
  applyState: (next: SessionState, options?: { flush?: boolean }) => void;
  bumpGeneration: () => void;
  clearSessionQueries: () => void;
  onSessionChange?: (state: SessionState) => void;
}

/**
 * Reconcile a tab's in-memory session with `localStorage` after a `storage` event, tab focus,
 * or request-time drift check.
 */
export function syncSessionWithStorage(
  options: SyncSessionWithStorageOptions,
): StorageSyncAction {
  const { tokenKey = 'jwt_token' } = options;
  const current = options.getSession();
  const rawStored = getTokenFromStorage(tokenKey);
  const stored = readStoredSession(tokenKey);
  const action = reconcileSessionWithStorage(current, stored);

  if (action.type === 'noop') return action;

  if (action.type === 'rotate') {
    options.applyState(action.next, { flush: false });
    return action;
  }

  options.bumpGeneration();

  if (action.type === 'logout') {
    // Only remove an already-expired token we just read; never clear a slot another tab emptied
    // or replaced.
    if (
      rawStored !== null &&
      isTokenExpired(Number(rawStored.expires)) &&
      getTokenFromStorage(tokenKey)?.token === rawStored.token
    ) {
      clearTokenInStorage(tokenKey);
    }
    options.applyState(ANONYMOUS_SESSION, { flush: true });
    options.clearSessionQueries();
    options.onSessionChange?.(ANONYMOUS_SESSION);
    return action;
  }

  // Unmount the previous user before removing cached queries so old screens cannot refetch with
  // the new token and the new user's hydration query is not cancelled by `clearSessionQueries`.
  if (current.token !== null) {
    options.applyState(ANONYMOUS_SESSION, { flush: true });
  }
  options.clearSessionQueries();
  options.applyState(action.next, { flush: true });
  options.onSessionChange?.(action.next);
  return action;
}
