import { createRoute } from '@tanstack/react-router';
import type { FeatureRoutes, WalletRouteTrees } from '../../route-trees';
import { BalanceAndTopupView } from './views/BalanceAndTopupView';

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
