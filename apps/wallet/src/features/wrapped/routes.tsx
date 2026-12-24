import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import type { FeatureRouter, FeatureRoutes, WalletRouteTrees } from '../../route-trees';
import { wrappedSearchSchema } from './hooks/card-search.pure';

const WrappedView = lazyRouteComponent(() => import('./views/WrappedView'), 'WrappedView');

export function registerRoutes(trees: WalletRouteTrees) {
  return {
    authenticated: [
      createRoute({
        getParentRoute: () => trees.authenticated,
        path: '/wrapped',
        validateSearch: (search: Record<string, unknown>) => wrappedSearchSchema.parse(search),
        component: WrappedView,
      }),
    ],
  } as const satisfies FeatureRoutes;
}

export type WrappedRouter = FeatureRouter<ReturnType<typeof registerRoutes>>;
