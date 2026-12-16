import { decodeSudososToken, type SessionContextValue, type SessionStatus } from '@sudosos/api';
import { sanitizeNextPath } from '@sudosos/auth';

export type RouteTree = 'public' | 'guest' | 'pre-tos' | 'authenticated';

/** Paths of the sign-in flow itself. A `next` into one of them would send the guards in circles. */
const SESSION_ENTRY_PATHS: ReadonlySet<string> = new Set([
  '/login',
  '/tos',
  '/auth/gewisweb/callback',
]);

/** Paths served by another SudoSOS app on this origin. */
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

/** Whether a path belongs to another app, so going there needs a document navigation. */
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

/**
 * Where a signed-in session goes after completing a sign-in flow: pre-ToS sessions always go to
 * `/tos` (preserving `next`), never straight to `/backoffice/...` or public routes like `/terms`.
 */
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

/** Run before router history or a login guard can retain Stripe's query string. */
export function cleanPaymentReturn(url: URL) {
  if (
    url.pathname !== '/' ||
    !['depositId', 'payment_intent', 'payment_intent_client_secret', 'redirect_status'].some((k) =>
      url.searchParams.has(k),
    )
  )
    return;
  const id = readDepositId(url.searchParams);
  return id ? `/?depositId=${id}` : '/';
}

/** Whether a session belongs to a person using the wallet: not a till (POS account or POS token) and not an integration. */
export function isWalletSession(user: { type?: string }, token: string): boolean {
  return (
    user.type !== 'POINT_OF_SALE' &&
    user.type !== 'INTEGRATION' &&
    decodeSudososToken(token).posId === undefined
  );
}

const activityTypes = new Set(['MEMBER', 'VOUCHER', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE']);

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
