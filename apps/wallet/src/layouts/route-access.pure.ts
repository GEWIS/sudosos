import {
  decodeSudososToken,
  isEligiblePayoutRequesterType,
  type SessionContextValue,
  type SessionStatus,
} from '@sudosos/api';
import { sanitizeNextPath } from '@sudosos/auth';

export type RouteTree = 'public' | 'guest' | 'pre-tos' | 'authenticated';

const SESSION_ENTRY_PATHS: ReadonlySet<string> = new Set([
  '/login',
  '/tos',
  '/auth/gewisweb/callback',
  '/backoffice/login',
  '/backoffice/tos',
]);

const OTHER_APP_PATHS = ['/backoffice'];
const GEWISWEB_CALLBACK_PATH = '/auth/gewisweb/callback';

function pathnameOf(path: string): string {
  const pathname = path.split(/[?#]/)[0] ?? '/';
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

export function safeNext(raw: string | null | undefined): string {
  const next = sanitizeNextPath(raw, '/');
  return SESSION_ENTRY_PATHS.has(pathnameOf(next)) ? '/' : next;
}

export function readNextParam(searchStr: string): string {
  return safeNext(new URLSearchParams(searchStr).get('next'));
}

export function isOtherAppPath(path: string): boolean {
  const pathname = pathnameOf(path);
  return OTHER_APP_PATHS.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function isGewiswebCallbackPath(pathname: string): boolean {
  return pathnameOf(pathname) === GEWISWEB_CALLBACK_PATH;
}

function withNext(path: '/login' | '/tos', next: string): string {
  return `${path}?next=${encodeURIComponent(safeNext(next))}`;
}

export function postSignInTarget(status: SessionStatus, next: string): string {
  const target = safeNext(next);
  if (status === 'pre-tos') return withNext('/tos', target);
  return target;
}

export function routeRedirect(
  tree: RouteTree,
  status: SessionStatus,
  location: { href: string; searchStr: string },
): string | null {
  switch (tree) {
    case 'public':
      return null;
    case 'guest':
      return status === 'anonymous'
        ? null
        : postSignInTarget(status, readNextParam(location.searchStr));
    case 'pre-tos':
      if (status === 'anonymous') return withNext('/login', readNextParam(location.searchStr));
      if (status === 'authenticated') return readNextParam(location.searchStr);
      return null;
    case 'authenticated':
      if (status === 'anonymous') return withNext('/login', location.href);
      if (status === 'pre-tos') return withNext('/tos', location.href);
      return null;
    default:
      return null;
  }
}

export function readDepositId(search: URLSearchParams) {
  const values = search.getAll('depositId');
  const raw = values[0] ?? '';
  return values.length === 1 && /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw))
    ? Number(raw)
    : undefined;
}

const STRIPE_RETURN_PARAMS = ['payment_intent', 'payment_intent_client_secret', 'redirect_status'];

const hasAnyParam = (url: URL, names: readonly string[]) => names.some((name) => url.searchParams.has(name));

function publicPaymentUuid(pathname: string) {
  const segment = /^\/pay\/([^/]+)\/?$/.exec(pathname)?.[1];
  if (segment === undefined) return undefined;
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

export function publicPaymentReturn(url: URL) {
  const uuid = publicPaymentUuid(url.pathname);
  const clientSecret = url.searchParams.get('payment_intent_client_secret');
  return uuid && clientSecret ? { uuid, clientSecret } : undefined;
}

export function cleanPaymentReturn(url: URL) {
  if (publicPaymentUuid(url.pathname) !== undefined) {
    return hasAnyParam(url, STRIPE_RETURN_PARAMS) ? url.pathname : undefined;
  }
  if (url.pathname !== '/' || !hasAnyParam(url, ['depositId', ...STRIPE_RETURN_PARAMS])) return undefined;
  const id = readDepositId(url.searchParams);
  return id ? `/?depositId=${id}` : '/';
}

export function isWalletSession(user: { type?: string }, token: string): boolean {
  return (
    user.type !== 'POINT_OF_SALE' &&
    user.type !== 'INTEGRATION' &&
    decodeSudososToken(token).posId === undefined
  );
}

const activityTypes = new Set(['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE']);

export function canOpenActivity({ user, token, can }: Pick<SessionContextValue, 'can' | 'user' | 'token'>): boolean {
  return (
    !!user?.type &&
    activityTypes.has(user.type) &&
    !!token &&
    isWalletSession(user, token) &&
    can('get', 'own', 'Transfer', '*') &&
    can('get', 'own', 'Transaction', '*')
  );
}

export function canOpenPayouts({ user, token, can }: Pick<SessionContextValue, 'can' | 'user' | 'token'>): boolean {
  return (
    !!user &&
    isEligiblePayoutRequesterType(user.type) &&
    !!token &&
    isWalletSession(user, token) &&
    can('get', 'own', 'PayoutRequest', '*') &&
    can('get', 'own', 'Balance', '*')
  );
}
