import { jwtDecode, type JwtPayload } from 'jwt-decode';

export type TokenKey = 'jwt_token' | 'pos_jwt_token';

export interface StoredToken {
  token: string;
  expires: string;
}

export type TermsOfServiceStatus = 'ACCEPTED' | 'NOT_ACCEPTED' | 'NOT_REQUIRED';

/**
 * Claims SudoSOS signs into its JWTs. They are a snapshot taken at signing time: the sliding
 * `Set-Authorization` refresh re-signs them unchanged, so only a login or
 * `GET /authentication/refreshToken` updates them.
 */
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
  /** Set on lesser tokens (PIN/NFC/EAN/QR login at a point of sale). */
  posId?: number;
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
  if (key === 'pos_jwt_token') {
    const decoded = jwtDecode<DecodedSudososToken>(rawToken);
    if (!decoded.user?.pointOfSale) {
      throw new Error(
        'Refused to store non-POS token in pos_jwt_token: decoded JWT lacks user.pointOfSale.',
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

/**
 * Whether two JWTs represent the same session identity and security claims
 * (`user.id`, `posId`, `acceptedToS`, `overrideMaintenance`).
 */
export function hasSameSessionClaims(currentRaw: string, nextRaw: string): boolean {
  try {
    const current = decodeSudososToken(currentRaw);
    const next = decodeSudososToken(nextRaw);
    return (
      current.user?.id !== undefined &&
      current.user.id === next.user?.id &&
      current.posId === next.posId &&
      current.acceptedToS === next.acceptedToS &&
      current.overrideMaintenance === next.overrideMaintenance
    );
  } catch {
    return false;
  }
}

/**
 * Whether a token from a `Set-Authorization` header may replace the stored token.
 *
 * The backend re-signs the claims of the token the request carried. A response can arrive after
 * logout, after a login as someone else, after `/refreshToken` stored newer claims (for example
 * an accepted ToS), or after a later response already rotated the token. Only a newer re-signed
 * copy of the stored identity and claims may replace it.
 */
export function shouldApplyRotatedToken(currentRaw: string | null, rotatedRaw: string): boolean {
  if (!currentRaw || !hasSameSessionClaims(currentRaw, rotatedRaw)) return false;
  try {
    const current = decodeSudososToken(currentRaw);
    const rotated = decodeSudososToken(rotatedRaw);
    return (
      typeof rotated.exp === 'number' &&
      typeof current.exp === 'number' &&
      rotated.exp > current.exp
    );
  } catch {
    return false;
  }
}
