import { readStoredSession, sessionStatus } from '@sudosos/api';
import { redirect, type ParsedLocation } from '@tanstack/react-router';
import { routeRedirect, type RouteTree } from './route-access.pure';

export function guardRouteTree(tree: RouteTree, location: ParsedLocation): void {
  const target = routeRedirect(tree, sessionStatus(readStoredSession()), location);
  if (target === null) return;
  throw redirect({ href: target.href, replace: true, reloadDocument: target.document });
}
