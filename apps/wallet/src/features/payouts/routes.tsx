import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import type { FeatureRouter, FeatureRoutes, WalletRouteTrees } from '../../route-trees';
import { payoutsSearchSchema } from './search.pure';

const PayoutsView = lazyRouteComponent(() => import('./views/PayoutsView'), 'PayoutsView');

export function registerRoutes(trees: WalletRouteTrees) {
  return {
    authenticated: [
      createRoute({
        getParentRoute: () => trees.authenticated,
        path: '/payouts',
        validateSearch: (search: Record<string, unknown>) => payoutsSearchSchema.parse(search),
        component: PayoutsView,
      }),
    ],
  } as const satisfies FeatureRoutes;
}

export type PayoutsRouter = FeatureRouter<ReturnType<typeof registerRoutes>>;
