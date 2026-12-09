import { createRoute, type AnyRootRoute } from '@tanstack/react-router';
import { BackofficeHomeView } from './views/BackofficeHomeView';

export function registerRoutes(rootRoute: AnyRootRoute) {
  return [
    createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: BackofficeHomeView,
    }),
  ];
}
