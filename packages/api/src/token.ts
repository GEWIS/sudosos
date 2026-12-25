import { jwtDecode, type JwtPayload } from 'jwt-decode';

export type TokenKey = 'jwt_token' | 'pos_jwt_token' | 'pos_home_jwt_token';

export interface StoredToken {
  token: string;
  expires: string;
}

export type TermsOfServiceStatus = 'ACCEPTED' | 'NOT_ACCEPTED' | 'NOT_REQUIRED';

export interface SessionOrgan {
  id: number;
  firstName?: string;
  lastName?: string;
  nickname?: string;
  active?: boolean;
  deleted?: boolean;
  type?: string;
  productSelfService?: boolean;
}

export interface DecodedSudososToken extends JwtPayload {
  user?: {
    id: number;
    firstName?: string;
    lastName?: string;
    nickname?: string;
    email?: string;
    type?: string;
    active?: boolean;
    extensiveDataProcessing?: boolean;
    pointOfSale?: { id: number; name?: string };
  };
  acceptedToS?: TermsOfServiceStatus;
  overrideMaintenance?: boolean;
  posId?: number;
  roles?: readonly string[];
  roleIds?: readonly number[];
  organs?: readonly SessionOrgan[];
}

export function parseToken(rawToken: string): StoredToken {
  const decoded = jwtDecode<JwtPayload>(rawToken);
  if (typeof decoded.exp !== 'number') {
    throw new Error('JWT token is missing numeric exp claim.');
  }
  return { token: rawToken, expires: String(decoded.exp) };
}

export function isTokenExpired(expiresEpochSeconds: number, nowMs = Date.now()): boolean {
  if (!Number.isFinite(expiresEpochSeconds) || expiresEpochSeconds > 1_000_000_000_000) {
    return true;
  }
  return nowMs >= expiresEpochSeconds * 1000;
}

export function setTokenInStorage(rawToken: string, key: TokenKey = 'jwt_token'): StoredToken {
  if (key === 'pos_jwt_token' || key === 'pos_home_jwt_token') {
    const decoded = jwtDecode<DecodedSudososToken>(rawToken);
    if (!decoded.user?.pointOfSale) {
      throw new Error(
        `Refused to store non-POS token in ${key}: decoded JWT lacks user.pointOfSale.`,
      );
    }
  }
  const parsed = parseToken(rawToken);
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(key, JSON.stringify(parsed));
  }
  return parsed;
}

export function getTokenFromStorage(key: TokenKey = 'jwt_token'): StoredToken | null {
  if (typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredToken>;
    if (typeof parsed.token !== 'string' || typeof parsed.expires !== 'string') {
      return null;
    }
    return { token: parsed.token, expires: parsed.expires };
  } catch {
    return null;
  }
}

export function clearTokenInStorage(key: TokenKey = 'jwt_token'): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(key);
  }
}

export function getValidToken(key: TokenKey = 'jwt_token', nowMs = Date.now()): string | null {
  const stored = getTokenFromStorage(key);
  if (!stored) return null;
  if (isTokenExpired(Number(stored.expires), nowMs)) {
    return null;
  }
  return stored.token;
}

export function decodeSudososToken(rawToken: string): DecodedSudososToken {
  return jwtDecode<DecodedSudososToken>(rawToken);
}

function normalizedRoles(roles: readonly string[] | undefined): string[] {
  return Array.isArray(roles) ? [...roles].sort() : [];
}

function normalizedOrgans(organs: readonly SessionOrgan[] | undefined): string[] {
  return Array.isArray(organs)
    ? organs
        .map(
          (organ) =>
            `${organ.id}:${organ.deleted === true}:${organ.productSelfService === true}`,
        )
        .sort()
    : [];
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function hasSameSessionClaims(currentRaw: string, nextRaw: string): boolean {
  try {
    const current = decodeSudososToken(currentRaw);
    const next = decodeSudososToken(nextRaw);
    return (
      current.user?.id !== undefined &&
      current.user.id === next.user?.id &&
      current.posId === next.posId &&
      current.acceptedToS === next.acceptedToS &&
      current.overrideMaintenance === next.overrideMaintenance &&
      sameStringList(normalizedRoles(current.roles), normalizedRoles(next.roles)) &&
      sameStringList(normalizedOrgans(current.organs), normalizedOrgans(next.organs))
    );
  } catch {
    return false;
  }
}

function isNewerTokenForSameSession(currentRaw: string, rotatedRaw: string): boolean {
  try {
    const current = decodeSudososToken(currentRaw);
    const rotated = decodeSudososToken(rotatedRaw);
    return (
      current.user?.id !== undefined &&
      current.user.id === rotated.user?.id &&
      current.posId === rotated.posId &&
      typeof rotated.exp === 'number' &&
      typeof current.exp === 'number' &&
      rotated.exp > current.exp
    );
  } catch {
    return false;
  }
}

export function shouldApplyRotatedToken(currentRaw: string | null, rotatedRaw: string): boolean {
  return (
    currentRaw !== null &&
    isNewerTokenForSameSession(currentRaw, rotatedRaw) &&
    hasSameSessionClaims(currentRaw, rotatedRaw)
  );
}

export function rotationChangesSessionClaims(
  currentRaw: string | null,
  rotatedRaw: string,
): boolean {
  return (
    currentRaw !== null &&
    isNewerTokenForSameSession(currentRaw, rotatedRaw) &&
    !hasSameSessionClaims(currentRaw, rotatedRaw)
  );
}
