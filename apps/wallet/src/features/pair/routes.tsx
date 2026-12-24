import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import type { FeatureRouter, FeatureRoutes, WalletRouteTrees } from '../../route-trees';

const PairView = lazyRouteComponent(() => import('./views/PairView'), 'PairView');

export function registerRoutes(trees: WalletRouteTrees) {
  const pair = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/pair',
    validateSearch: (search: Record<string, unknown>): { session?: string } =>
      typeof search.session === 'string' && search.session ? { session: search.session } : {},
    component: PairView,
  });

  return { authenticated: [pair] } as const satisfies FeatureRoutes;
}

export type PairRouter = FeatureRouter<ReturnType<typeof registerRoutes>>;
