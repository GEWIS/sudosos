import { readStoredSession } from '@sudosos/api';
import { redirect, type ParsedLocation } from '@tanstack/react-router';
import { isWalletAppPath, routeRedirect, type RouteTree } from './route-access.pure';

export function redirectTo(href: string): never {
  throw redirect({ href, replace: true, reloadDocument: isWalletAppPath(href) });
}

export function guardRouteTree(tree: RouteTree, location: ParsedLocation): void {
  const target = routeRedirect(tree, readStoredSession(), location);
  if (target !== null) redirectTo(target);
}
