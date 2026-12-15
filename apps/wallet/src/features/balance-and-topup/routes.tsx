import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import type { FeatureRoutes, WalletRouteTrees } from '../../route-trees';

// Stripe and the checkout form stay out of the main bundle.
const BalanceAndTopupView = lazyRouteComponent(
  () => import('./views/BalanceAndTopupView'),
  'BalanceAndTopupView',
);

export function registerRoutes(trees: WalletRouteTrees): FeatureRoutes {
  return {
    authenticated: [
      createRoute({
        getParentRoute: () => trees.authenticated,
        path: '/',
        component: BalanceAndTopupView,
      }),
    ],
  };
}
