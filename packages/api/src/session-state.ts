import type {
  AuthenticationResponse,
  OrganBrandingResponse,
  RoleWithPermissionsResponse,
} from './generated/types.gen';
import type { PermissionEntry } from './rbac';
import {
  clearTokenInStorage,
  decodeSudososToken,
  getTokenFromStorage,
  getValidToken,
  hasSameSessionClaims,
  isTokenExpired,
  type DecodedSudososToken,
  type SessionOrgan,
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
  organs: readonly SessionOrgan[];
  organBranding: readonly OrganBrandingResponse[];
  permissions: readonly PermissionEntry[];
  acceptedToS: TermsOfServiceStatus | null;
  overrideMaintenance: boolean;
  hydrated: boolean;
}

export type SessionStatus = 'anonymous' | 'pre-tos' | 'authenticated';

export type HydrationStatus = 'idle' | 'pending' | 'error' | 'ready';

export const ANONYMOUS_SESSION: SessionState = {
  token: null,
  user: null,
  organs: [],
  organBranding: [],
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
  if (state.acceptedToS !== 'ACCEPTED' && state.acceptedToS !== 'NOT_REQUIRED') return 'pre-tos';
  return 'authenticated';
}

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

function toSessionOrgan(organ: SessionOrgan): SessionOrgan {
  const { id, firstName, lastName, nickname, active, deleted, type, productSelfService } = organ;
  return { id, firstName, lastName, nickname, active, deleted, type, productSelfService };
}

function organsFromList(organs: readonly SessionOrgan[] | undefined): SessionOrgan[] {
  return Array.isArray(organs) ? organs.map(toSessionOrgan) : [];
}

function toOrganBranding(entry: OrganBrandingResponse): OrganBrandingResponse {
  const { organId, theme, themeTier } = entry;
  return { organId, theme, themeTier };
}

function organBrandingFromList(
  branding: readonly OrganBrandingResponse[] | undefined,
): OrganBrandingResponse[] {
  return Array.isArray(branding) ? branding.map(toOrganBranding) : [];
}

export function sessionFromToken(token: string): SessionState {
  const decoded = decodeSudososToken(token);
  return {
    token,
    user: userFromClaims(decoded),
    organs: organsFromList(decoded.organs),
    organBranding: [],
    permissions: [],
    acceptedToS: toTermsOfServiceStatus(decoded.acceptedToS),
    overrideMaintenance: decoded.overrideMaintenance === true,
    hydrated: false,
  };
}

export function sessionFromAuthResponse(response: AuthenticationResponse): SessionState {
  const decoded = decodeSudososToken(response.token);
  const { id, firstName, lastName, nickname, email, type, active, extensiveDataProcessing } =
    response.user;
  return {
    token: response.token,
    user: { id, firstName, lastName, nickname, email, type, active, extensiveDataProcessing },
    organs: organsFromList(response.organs),
    organBranding: organBrandingFromList(response.organBranding),
    permissions: flattenPermissions(response.rolesWithPermissions),
    acceptedToS: toTermsOfServiceStatus(response.acceptedToS),
    overrideMaintenance: decoded.overrideMaintenance === true,
    hydrated: true,
  };
}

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

export function mayKeepSessionDuringMaintenance(
  maintenanceMode: boolean,
  session: Pick<SessionState, 'overrideMaintenance'>,
): boolean {
  return !maintenanceMode || session.overrideMaintenance;
}

export function shouldHydrateSession(input: {
  token: string | null;
  hydrated: boolean;
  maintenanceMode: boolean;
  overrideMaintenance: boolean;
}): boolean {
  if (!input.token || input.hydrated) return false;
  return mayKeepSessionDuringMaintenance(input.maintenanceMode, input);
}

export function resolveHydrationStatus(input: {
  token: string | null;
  hydrated: boolean;
  hydrateEnabled: boolean;
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
}): HydrationStatus {
  if (input.hydrated) return 'ready';
  if (!input.token || !input.hydrateEnabled) return 'idle';
  if (input.isError && !input.isFetching) return 'error';
  if (input.isPending || input.isFetching) return 'pending';
  return 'idle';
}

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

  if (current.token !== null) {
    options.applyState(ANONYMOUS_SESSION, { flush: true });
  }
  options.clearSessionQueries();
  options.applyState(action.next, { flush: true });
  options.onSessionChange?.(action.next);
  return action;
}
