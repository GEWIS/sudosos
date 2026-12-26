import { useSessionTheme, type QueryClient, type SessionContextValue } from '@sudosos/api';
import type { CredentialHandoff } from '@sudosos/auth';
import { DocumentTitleProvider, isGewisTheme, useApplyTheme } from '@sudosos/ui';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  getRouteApi,
  Outlet,
  type AnyRoute,
  type AnyRouter,
  type RouteIds,
} from '@tanstack/react-router';
import { AuthenticatedLayout } from './layouts/AuthenticatedLayout';
import { guardRouteTree, redirectTo } from './layouts/guards';
import { PreTosLayout } from './layouts/PreTosLayout';
import { PublicLayout } from './layouts/PublicLayout';
import { WalletNotFound } from './layouts/WalletNotFound';

export interface WalletRouterContext {
  session: SessionContextValue;
  credentials: CredentialHandoff;
  queryClient: QueryClient;
}

function RootLayout() {
  const { resolvedTheme } = useSessionTheme('sudosos-red', isGewisTheme);
  useApplyTheme(resolvedTheme);
  return (
    <DocumentTitleProvider>
      <div className="min-h-screen bg-background text-foreground">
        <Outlet />
      </div>
    </DocumentTitleProvider>
  );
}

export function createRouteTrees() {
  const root = createRootRouteWithContext<WalletRouterContext>()({
    component: RootLayout,
    notFoundComponent: WalletNotFound,
  });
  const publicTree = createRoute({
    getParentRoute: () => root,
    id: 'public',
    component: PublicLayout,
  });
  const guest = createRoute({
    getParentRoute: () => publicTree,
    id: 'guest',
    beforeLoad: ({ location }) => guardRouteTree('guest', location),
  });
  const preTos = createRoute({
    getParentRoute: () => root,
    id: 'pre-tos',
    component: PreTosLayout,
    beforeLoad: ({ location }) => guardRouteTree('pre-tos', location),
  });
  const authenticated = createRoute({
    getParentRoute: () => root,
    id: 'authenticated',
    component: AuthenticatedLayout,
    beforeLoad: ({ location }) => guardRouteTree('authenticated', location),
  });
  return { root, public: publicTree, guest, preTos, authenticated };
}

export type WalletRouteTrees = ReturnType<typeof createRouteTrees>;

export interface FeatureRoutes {
  readonly guest?: readonly AnyRoute[];
  readonly public?: readonly AnyRoute[];
  readonly preTos?: readonly AnyRoute[];
  readonly authenticated?: readonly AnyRoute[];
}

export interface FeatureRouteModule {
  registerRoutes: (trees: WalletRouteTrees) => FeatureRoutes;
}

type RouteTuple<T extends readonly AnyRoute[] | undefined> = T extends readonly AnyRoute[]
  ? [...T]
  : [];

export function assembleWalletRouteTree<
  const TGuest extends readonly AnyRoute[] = readonly [],
  const TPublic extends readonly AnyRoute[] = readonly [],
  const TPreTos extends readonly AnyRoute[] = readonly [],
  const TAuthenticated extends readonly AnyRoute[] = readonly [],
>(
  trees: WalletRouteTrees,
  routes: {
    readonly guest?: TGuest;
    readonly public?: TPublic;
    readonly preTos?: TPreTos;
    readonly authenticated?: TAuthenticated;
  },
) {
  const guestRoutes = (routes.guest ? [...routes.guest] : []) as RouteTuple<TGuest>;
  const publicRoutes = (routes.public ? [...routes.public] : []) as RouteTuple<TPublic>;
  const preTosRoutes = (routes.preTos ? [...routes.preTos] : []) as RouteTuple<TPreTos>;
  const authenticatedRoutes = (
    routes.authenticated ? [...routes.authenticated] : []
  ) as RouteTuple<TAuthenticated>;

  const legacyAdmin = createRoute({
    getParentRoute: () => trees.root,
    path: '/admin',
    beforeLoad: () => redirectTo('/backoffice'),
  });
  const legacyAdminSubpath = createRoute({
    getParentRoute: () => trees.root,
    path: '/admin/$',
    beforeLoad: () => redirectTo('/backoffice'),
  });

  return trees.root.addChildren([
    legacyAdmin,
    legacyAdminSubpath,
    trees.public.addChildren([trees.guest.addChildren(guestRoutes), ...publicRoutes]),
    trees.preTos.addChildren(preTosRoutes),
    trees.authenticated.addChildren(authenticatedRoutes),
  ]);
}

type RouteGroup<TRoutes, K extends keyof FeatureRoutes> = K extends keyof TRoutes
  ? NonNullable<TRoutes[K]> extends readonly AnyRoute[]
    ? NonNullable<TRoutes[K]>
    : readonly []
  : readonly [];

export type FeatureRouter<TRoutes extends FeatureRoutes> = ReturnType<
  typeof createRouter<
    ReturnType<
      typeof assembleWalletRouteTree<
        RouteGroup<TRoutes, 'guest'>,
        RouteGroup<TRoutes, 'public'>,
        RouteGroup<TRoutes, 'preTos'>,
        RouteGroup<TRoutes, 'authenticated'>
      >
    >
  >
>;

export function createFeatureRouteApi<TRouter extends AnyRouter>() {
  return <const TId extends RouteIds<TRouter['routeTree']>>(id: TId) => {
    const api = getRouteApi<TId, TRouter>(id);
    return {
      id: api.id,
      useLoaderData: () => api.useLoaderData<TRouter>(),
      useRouteContext: () => api.useRouteContext<TRouter>(),
      useSearch: () => api.useSearch<TRouter>(),
      useParams: () => api.useParams<TRouter>(),
    };
  };
}
