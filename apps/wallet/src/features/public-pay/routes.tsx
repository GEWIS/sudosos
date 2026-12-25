import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import type { FeatureRouter, FeatureRoutes, WalletRouteTrees } from '../../route-trees';

const PublicPayView = lazyRouteComponent(() => import('./views/PublicPayView'), 'PublicPayView');

export function registerRoutes(trees: WalletRouteTrees) {
  const pay = createRoute({
    getParentRoute: () => trees.public,
    path: '/pay/$id',
    component: PublicPayView,
  });

  return { public: [pay] } as const satisfies FeatureRoutes;
}

export type PublicPayRouter = FeatureRouter<ReturnType<typeof registerRoutes>>;
