import type { QueryClient, SessionContextValue } from '@sudosos/api';
import { createRootRouteWithContext, createRoute, Outlet, type AnyRoute } from '@tanstack/react-router';
import { BackofficeLayout } from './layouts/BackofficeLayout';
import { guardRouteTree } from './layouts/guards';
import { PublicLayout } from './layouts/PublicLayout';

export interface BackofficeRouterContext {
  session: SessionContextValue;
  queryClient: QueryClient;
}

function RootLayout() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Outlet />
    </div>
  );
}

export function createRouteTrees() {
  const root = createRootRouteWithContext<BackofficeRouterContext>()({ component: RootLayout });
  const guest = createRoute({
    getParentRoute: () => root,
    id: 'guest',
    component: PublicLayout,
    beforeLoad: ({ location }) => guardRouteTree('guest', location),
  });
  const signedIn = createRoute({
    getParentRoute: () => root,
    id: 'signed-in',
    component: BackofficeLayout,
    beforeLoad: ({ location }) => guardRouteTree('signed-in', location),
  });
  return { root, guest, signedIn };
}

export type BackofficeRouteTrees = ReturnType<typeof createRouteTrees>;

export interface FeatureRoutes {
  readonly guest?: readonly AnyRoute[];
  readonly signedIn?: readonly AnyRoute[];
}

export interface FeatureRouteModule {
  registerRoutes: (trees: BackofficeRouteTrees) => FeatureRoutes;
}

export function assembleRouteTree(
  trees: BackofficeRouteTrees,
  routes: { guest: AnyRoute[]; signedIn: AnyRoute[] },
) {
  return trees.root.addChildren([
    trees.guest.addChildren(routes.guest),
    trees.signedIn.addChildren(routes.signedIn),
  ]);
}
