import { isBackofficeSession, sessionStatus, type SessionState } from '@sudosos/api';
import { sanitizeNextPath } from '@sudosos/auth';

export type RouteTree = 'public' | 'guest' | 'pre-tos' | 'authenticated';

export const BACKOFFICE_BASE = '/backoffice';

export const SESSION_ENTRY_PATHS: ReadonlySet<string> = new Set([
  '/login',
  '/tos',
  '/auth/gewisweb/callback',
  '/backoffice/login',
  '/backoffice/tos',
]);

function pathnameOf(path: string): string {
  const pathname = path.split(/[?#]/)[0] ?? '/';
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

export function safeBackofficeNext(raw: string | null | undefined): string {
  const next = sanitizeNextPath(raw, BACKOFFICE_BASE);
  return SESSION_ENTRY_PATHS.has(pathnameOf(next)) ? BACKOFFICE_BASE : next;
}

export function readBackofficeNextParam(searchStr: string): string {
  return safeBackofficeNext(new URLSearchParams(searchStr).get('next'));
}

export function isWalletAppPath(path: string): boolean {
  const pathname = pathnameOf(path);
  return pathname !== BACKOFFICE_BASE && !pathname.startsWith(`${BACKOFFICE_BASE}/`);
}

export function publicBackofficeHref(location: { href: string; publicHref?: string }): string {
  if (location.publicHref) return location.publicHref;
  const pathname = pathnameOf(location.href);
  if (pathname === BACKOFFICE_BASE || pathname.startsWith(`${BACKOFFICE_BASE}/`)) {
    return location.href;
  }
  return `${BACKOFFICE_BASE}${location.href.startsWith('/') ? location.href : `/${location.href}`}`;
}

function withBackofficeNext(path: '/backoffice/login' | '/backoffice/tos', next: string): string {
  return `${path}?next=${encodeURIComponent(safeBackofficeNext(next))}`;
}

export function routeRedirect(
  tree: RouteTree,
  session: Pick<SessionState, 'token' | 'user' | 'acceptedToS'>,
  location: { href: string; publicHref?: string; searchStr: string },
): string | null {
  const status = sessionStatus(session);

  if (session.token && !isBackofficeSession(session.user, session.token)) {
    if (tree === 'authenticated' || tree === 'public') return null;
    return BACKOFFICE_BASE;
  }

  switch (tree) {
    case 'public':
      return null;
    case 'guest':
      if (status === 'anonymous') return null;
      if (status === 'pre-tos') {
        return withBackofficeNext('/backoffice/tos', readBackofficeNextParam(location.searchStr));
      }
      return readBackofficeNextParam(location.searchStr);
    case 'pre-tos':
      if (status === 'anonymous') {
        return withBackofficeNext('/backoffice/login', readBackofficeNextParam(location.searchStr));
      }
      if (status === 'authenticated') {
        return readBackofficeNextParam(location.searchStr);
      }
      return null;
    case 'authenticated':
      if (status === 'anonymous') {
        return withBackofficeNext('/backoffice/login', publicBackofficeHref(location));
      }
      if (status === 'pre-tos') {
        return withBackofficeNext('/backoffice/tos', publicBackofficeHref(location));
      }
      return null;
  }
}
