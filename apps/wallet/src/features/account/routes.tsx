import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import type { FeatureRoutes, WalletRouteTrees } from '../../route-trees';

const ProfileView = lazyRouteComponent(() => import('./views/ProfileView'), 'ProfileView');

export function registerRoutes(trees: WalletRouteTrees): FeatureRoutes {
  return {
    authenticated: [
      createRoute({
        getParentRoute: () => trees.authenticated,
        path: '/profile',
        component: ProfileView,
      }),
    ],
  };
}
