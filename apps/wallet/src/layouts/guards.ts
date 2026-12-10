import { readStoredSession, sessionStatus } from '@sudosos/api';
import { redirect, type ParsedLocation } from '@tanstack/react-router';
import { isOtherAppPath, routeRedirect, type RouteTree } from './route-access.pure';

export function redirectTo(href: string): never {
  throw redirect({ href, replace: true, reloadDocument: isOtherAppPath(href) });
}

/**
 * `beforeLoad` guard of a route tree. It reads the stored token, not React state, so it never
 * sees a stale render; `SudososApiProvider`'s `onSessionChange` re-runs it after every change.
 */
export function guardRouteTree(tree: RouteTree, location: ParsedLocation): void {
  const target = routeRedirect(tree, sessionStatus(readStoredSession()), location);
  if (target !== null) redirectTo(target);
}
