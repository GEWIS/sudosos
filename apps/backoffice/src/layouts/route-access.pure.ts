import { decodeSudososToken, type SessionStatus, type SessionUser } from '@sudosos/api';
import { sanitizeNextPath } from '@sudosos/auth';

export const BACKOFFICE_BASEPATH = '/backoffice';
export const BACKOFFICE_HOME = `${BACKOFFICE_BASEPATH}/`;
const LOGIN_PATH = `${BACKOFFICE_BASEPATH}/login`;

export type RouteTree = 'guest' | 'signed-in';

export interface RouteTarget {
  href: string;
  document: boolean;
}

function pathnameOf(path: string): string {
  const pathname = path.split(/[?#]/)[0] ?? '/';
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

function isInsideBackoffice(path: string): boolean {
  const pathname = pathnameOf(path);
  return pathname === BACKOFFICE_BASEPATH || pathname.startsWith(`${BACKOFFICE_BASEPATH}/`);
}

export function backofficeNext(raw: string | null | undefined): string {
  const next = sanitizeNextPath(raw, BACKOFFICE_HOME);
  if (!isInsideBackoffice(next) || pathnameOf(next) === LOGIN_PATH) return BACKOFFICE_HOME;
  return next;
}

export function readNextParam(searchStr: string): string {
  return backofficeNext(new URLSearchParams(searchStr).get('next'));
}

export function toInternalPath(publicPath: string): string {
  const rest = publicPath.slice(BACKOFFICE_BASEPATH.length);
  return rest.startsWith('/') ? rest : `/${rest}`;
}

function walletTermsGate(next: string): RouteTarget {
  return { href: `/tos?next=${encodeURIComponent(next)}`, document: true };
}

export function routeRedirect(
  tree: RouteTree,
  status: SessionStatus,
  location: { publicHref: string; searchStr: string },
): RouteTarget | null {
  if (tree === 'guest') {
    if (status === 'anonymous') return null;
    const next = readNextParam(location.searchStr);
    if (status === 'pre-tos') return walletTermsGate(next);
    return { href: toInternalPath(next), document: false };
  }
  if (status === 'anonymous') {
    return { href: `/login?next=${encodeURIComponent(backofficeNext(location.publicHref))}`, document: false };
  }
  if (status === 'pre-tos') return walletTermsGate(backofficeNext(location.publicHref));
  return null;
}

export function isBackofficeSession(user: Pick<SessionUser, 'type'> | null, token: string | null): boolean {
  if (!user || !token || user.type === 'POINT_OF_SALE' || user.type === 'INTEGRATION') return false;
  return decodeSudososToken(token).posId === undefined;
}
