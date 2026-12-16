import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import type { FeatureRouter, FeatureRoutes, WalletRouteTrees } from '../../route-trees';
import { activitySearchSchema } from './search.pure';

const ActivityView = lazyRouteComponent(() => import('./views/ActivityView'), 'ActivityView');

export function registerRoutes(trees: WalletRouteTrees) {
  return {
    authenticated: [
      createRoute({
        getParentRoute: () => trees.authenticated,
        path: '/activity',
        validateSearch: (search: Record<string, unknown>) => activitySearchSchema.parse(search),
        component: ActivityView,
      }),
    ],
  } as const satisfies FeatureRoutes;
}

export type ActivityRouter = FeatureRouter<ReturnType<typeof registerRoutes>>;
