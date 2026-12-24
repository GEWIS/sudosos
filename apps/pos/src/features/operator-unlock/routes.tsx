import { createRoute, type AnyRootRoute } from '@tanstack/react-router';
import { TillHomeView } from './views/TillHomeView';

export function registerRoutes(rootRoute: AnyRootRoute) {
  return [
    createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: TillHomeView,
    }),
  ];
}
