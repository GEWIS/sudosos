import { ApiError, unwrap } from '../http';
import { refreshSessionToken } from '../restore-session';
import {
  clearTokenInStorage,
  decodeSudososToken,
  getTokenFromStorage,
  isTokenExpired,
  setTokenInStorage,
} from '../token';

export const HOME_TILL_TIMEZONE = 'Europe/Amsterdam';
export const HOME_TILL_RESET_HOUR = 5;

const HOME_TILL_META_KEY = 'pos_home_till_meta';
const HOME_TILL_OVERRIDE_SINCE_KEY = 'pos_home_override_since';

export interface StoredHomeTill {
  id: number;
  name: string;
  token: string;
  expiresAtSeconds: number;
}

export interface HomeTillInfo {
  id: number;
  name: string;
  expiresAtSeconds: number;
  isActive: boolean;
  nextResetAtMs: number | null;
}

export type HomeTillRenewalResult = 'refreshed' | 'revoked' | 'failed' | 'none';

interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

interface HomeTillMeta {
  id: number;
  name: string;
}

function zonedPartsAt(ms: number, timeZone: string): ZonedDateParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date(ms));
  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  const rawHour = read('hour');
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: read('minute'),
    second: read('second'),
  };
}

function wallClockUtcMs(parts: ZonedDateParts): number {
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
}

export function nextHomeResetAtMs(
  fromMs: number,
  timeZone = HOME_TILL_TIMEZONE,
  resetHour = HOME_TILL_RESET_HOUR,
): number {
  const local = zonedPartsAt(fromMs, timeZone);
  const dayOffset = local.hour < resetHour ? 0 : 1;
  const targetWallMs = Date.UTC(local.year, local.month - 1, local.day + dayOffset, resetHour, 0, 0);
  let guess = targetWallMs;
  for (let iteration = 0; iteration < 2; iteration += 1) {
    const atGuess = zonedPartsAt(guess, timeZone);
    guess += targetWallMs - wallClockUtcMs(atGuess);
  }
  return guess;
}

export function hasCrossedHomeReset(
  sinceMs: number,
  nowMs: number,
  timeZone = HOME_TILL_TIMEZONE,
  resetHour = HOME_TILL_RESET_HOUR,
): boolean {
  return nowMs >= nextHomeResetAtMs(sinceMs, timeZone, resetHour);
}

function readStorageItem(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorageItem(key: string, value: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

function removeStorageItem(key: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(key);
  } catch {
    return;
  }
}

function readHomeTillMeta(): HomeTillMeta | null {
  const raw = readStorageItem(HOME_TILL_META_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<HomeTillMeta>;
    if (
      typeof parsed.id !== 'number' ||
      !Number.isFinite(parsed.id) ||
      typeof parsed.name !== 'string'
    ) {
      return null;
    }
    return { id: parsed.id, name: parsed.name };
  } catch {
    return null;
  }
}

function resolveTillName(
  id: number,
  preferredName: string | undefined,
  tokenName: string | undefined,
): string {
  if (preferredName && preferredName.length > 0) return preferredName;
  if (tokenName && tokenName.length > 0) return tokenName;
  return `Till ${id}`;
}

export function readHomeOverrideSince(): number | null {
  const raw = readStorageItem(HOME_TILL_OVERRIDE_SINCE_KEY);
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function ensureHomeOverrideSince(nowMs = Date.now()): number {
  const existing = readHomeOverrideSince();
  if (existing !== null) return existing;
  writeStorageItem(HOME_TILL_OVERRIDE_SINCE_KEY, String(nowMs));
  return nowMs;
}

export function clearHomeOverrideSince(): void {
  removeStorageItem(HOME_TILL_OVERRIDE_SINCE_KEY);
}

export function clearStoredHomeTill(): void {
  clearTokenInStorage('pos_home_jwt_token');
  removeStorageItem(HOME_TILL_META_KEY);
  removeStorageItem(HOME_TILL_OVERRIDE_SINCE_KEY);
}

export function readHomeTill(nowMs = Date.now()): StoredHomeTill | null {
  const stored = getTokenFromStorage('pos_home_jwt_token');
  if (!stored) return null;
  const expiresAtSeconds = Number(stored.expires);
  if (isTokenExpired(expiresAtSeconds, nowMs)) {
    clearStoredHomeTill();
    return null;
  }
  let pos: { id: number; name?: string } | undefined;
  try {
    pos = decodeSudososToken(stored.token).user?.pointOfSale;
  } catch {
    clearStoredHomeTill();
    return null;
  }
  if (!pos || typeof pos.id !== 'number') {
    clearStoredHomeTill();
    return null;
  }
  const meta = readHomeTillMeta();
  const metaName = meta && meta.id === pos.id ? meta.name : undefined;
  return {
    id: pos.id,
    name: resolveTillName(pos.id, metaName, pos.name),
    token: stored.token,
    expiresAtSeconds,
  };
}

export function saveHomeTill(rawToken: string, name?: string): StoredHomeTill {
  const stored = setTokenInStorage(rawToken, 'pos_home_jwt_token');
  const pos = decodeSudososToken(rawToken).user?.pointOfSale;
  if (!pos || typeof pos.id !== 'number') {
    throw new Error(
      'Refused to store non-POS token in pos_home_jwt_token: decoded JWT lacks user.pointOfSale.',
    );
  }
  const resolvedName = resolveTillName(pos.id, name, pos.name);
  writeStorageItem(HOME_TILL_META_KEY, JSON.stringify({ id: pos.id, name: resolvedName }));
  clearHomeOverrideSince();
  return {
    id: pos.id,
    name: resolvedName,
    token: stored.token,
    expiresAtSeconds: Number(stored.expires),
  };
}

export function syncHomeTillToken(rawToken: string, name?: string): void {
  const existing = readHomeTill();
  if (!existing) return;
  let pos: { id: number; name?: string } | undefined;
  try {
    pos = decodeSudososToken(rawToken).user?.pointOfSale;
  } catch {
    return;
  }
  if (!pos || pos.id !== existing.id) return;
  if (rawToken !== existing.token) {
    try {
      setTokenInStorage(rawToken, 'pos_home_jwt_token');
    } catch {
      return;
    }
  }
  const nextName = resolveTillName(
    existing.id,
    name && name.length > 0 ? name : existing.name,
    pos.name,
  );
  if (nextName !== existing.name) {
    writeStorageItem(HOME_TILL_META_KEY, JSON.stringify({ id: existing.id, name: nextName }));
  }
}

export function consumeStartupHomeFlag(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const matchingKeys: string[] = [];
  let matched = false;
  for (const [key, value] of params.entries()) {
    if (key.toLowerCase() === 'home') {
      const normalized = value.trim().toLowerCase();
      if (normalized === '1' || normalized === 'true') {
        matched = true;
        matchingKeys.push(key);
      }
    }
  }
  if (!matched) return false;
  for (const key of matchingKeys) params.delete(key);
  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query.length > 0 ? `?${query}` : ''}${window.location.hash}`;
  window.history.replaceState(window.history.state, '', nextUrl);
  return true;
}

export async function renewStoredHomeTill(): Promise<HomeTillRenewalResult> {
  const stored = readHomeTill();
  if (!stored) return 'none';
  const sent = stored.token;
  try {
    const fresh = await unwrap(refreshSessionToken(sent));
    if (getTokenFromStorage('pos_home_jwt_token')?.token !== sent) return 'none';
    setTokenInStorage(fresh.token, 'pos_home_jwt_token');
    return 'refreshed';
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      if (getTokenFromStorage('pos_home_jwt_token')?.token === sent) {
        clearStoredHomeTill();
        return 'revoked';
      }
      return 'none';
    }
    return 'failed';
  }
}
