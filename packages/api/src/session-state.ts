import type { AuthenticationResponse, RoleWithPermissionsResponse } from './generated/types.gen';
import type { PermissionEntry } from './rbac';
import {
  clearTokenInStorage,
  decodeSudososToken,
  getValidToken,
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
 * session generation did not advance, the request was not cancelled, and a token is still stored.
 * Prevents an in-flight hydration from clobbering a newer `setSession()` (for example ToS
 * acceptance) or resurrecting a session after `logout()`.
 */
export async function hydrateSessionIfCurrent(options: {
  getGeneration: () => number;
  isCancelled: () => boolean;
  hasStoredToken: () => boolean;
  refresh: () => Promise<AuthenticationResponse>;
  apply: (response: AuthenticationResponse) => void;
}): Promise<AuthenticationResponse> {
  const generation = options.getGeneration();
  const response = await options.refresh();
  if (
    !options.isCancelled() &&
    options.getGeneration() === generation &&
    options.hasStoredToken()
  ) {
    options.apply(response);
  }
  return response;
}
