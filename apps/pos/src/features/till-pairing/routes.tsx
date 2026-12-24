import { createRoute, type AnyRootRoute } from '@tanstack/react-router';
import { TillView } from './views/TillView';

export function registerRoutes(rootRoute: AnyRootRoute) {
  return [
    createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: TillView,
    }),
  ];
}
