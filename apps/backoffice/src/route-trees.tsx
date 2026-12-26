import { useSessionTheme, type QueryClient, type SessionContextValue } from '@sudosos/api';
import type { CredentialHandoff } from '@sudosos/auth';
import { DocumentTitleProvider, isGewisTheme, useApplyTheme } from '@sudosos/ui';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  getRouteApi,
  Outlet,
  useMatches,
  type AnyRoute,
  type AnyRouter,
  type RouteIds,
} from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { BackofficeLayout } from './layouts/BackofficeLayout';
import { BackofficeNotFound } from './layouts/BackofficeNotFound';
import { guardRouteTree } from './layouts/guards';
import {
  isNavItemActive,
  type BackofficeDomainId,
  type BackofficeNavItem,
} from './layouts/navigation.pure';
import { PreTosLayout } from './layouts/PreTosLayout';
import { PublicLayout } from './layouts/PublicLayout';
import { useBackofficeNavItems } from './layouts/useBackofficeNavItems';

export type { BackofficeDomainId, BackofficeNavItem };

export interface BackofficeRouterContext {
  session: SessionContextValue;
  credentials: CredentialHandoff;
  queryClient: QueryClient;
  navItems: readonly BackofficeNavItem[];
}

function RootLayout() {
  const { t } = useTranslation();
  const { resolvedTheme } = useSessionTheme('sudosos-red', isGewisTheme);
  useApplyTheme(resolvedTheme);
  const pathname = useMatches({ select: (matches) => matches.at(-1)?.pathname ?? '/' });
  const section = useBackofficeNavItems().find((item) => isNavItemActive(pathname, item.to));
  return (
    <DocumentTitleProvider section={section && t(section.labelKey)}>
      <div className="min-h-dvh bg-background text-foreground">
        <Outlet />
      </div>
    </DocumentTitleProvider>
  );
}

export function createBackofficeRouteTrees() {
  const root = createRootRouteWithContext<BackofficeRouterContext>()({
    component: RootLayout,
    notFoundComponent: BackofficeNotFound,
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
    component: BackofficeLayout,
    beforeLoad: ({ location }) => guardRouteTree('authenticated', location),
  });
  return { root, public: publicTree, guest, preTos, authenticated };
}

export type BackofficeRouteTrees = ReturnType<typeof createBackofficeRouteTrees>;

export interface BackofficeFeatureRoutes {
  readonly guest?: readonly AnyRoute[];
  readonly public?: readonly AnyRoute[];
  readonly preTos?: readonly AnyRoute[];
  readonly authenticated?: readonly AnyRoute[];
}

export interface BackofficeFeatureRouteModule {
  registerRoutes: (trees: BackofficeRouteTrees) => BackofficeFeatureRoutes;
  readonly navItems?: readonly BackofficeNavItem[];
}

type RouteTuple<T extends readonly AnyRoute[] | undefined> = T extends readonly AnyRoute[]
  ? [...T]
  : [];

export function assembleBackofficeRouteTree<
  const TGuest extends readonly AnyRoute[] = readonly [],
  const TPublic extends readonly AnyRoute[] = readonly [],
  const TPreTos extends readonly AnyRoute[] = readonly [],
  const TAuthenticated extends readonly AnyRoute[] = readonly [],
>(
  trees: BackofficeRouteTrees,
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

  return trees.root.addChildren([
    trees.public.addChildren([trees.guest.addChildren(guestRoutes), ...publicRoutes]),
    trees.preTos.addChildren(preTosRoutes),
    trees.authenticated.addChildren(authenticatedRoutes),
  ]);
}

type RouteGroup<TRoutes, K extends keyof BackofficeFeatureRoutes> = K extends keyof TRoutes
  ? NonNullable<TRoutes[K]> extends readonly AnyRoute[]
    ? NonNullable<TRoutes[K]>
    : readonly []
  : readonly [];

export type BackofficeFeatureRouter<TRoutes extends BackofficeFeatureRoutes> = ReturnType<
  typeof createRouter<
    ReturnType<
      typeof assembleBackofficeRouteTree<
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
