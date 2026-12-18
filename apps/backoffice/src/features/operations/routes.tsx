import { createRoute, type AnyRootRoute } from '@tanstack/react-router';
import { BannersView } from './views/BannersView';

export function registerRoutes(rootRoute: AnyRootRoute) {
  return [
    createRoute({
      getParentRoute: () => rootRoute,
      path: '/operations/banners',
      component: BannersView,
    }),
  ];
}
