import { createRoute, type AnyRootRoute } from '@tanstack/react-router';
import { CheckoutView } from './views/CheckoutView';

export function registerRoutes(rootRoute: AnyRootRoute) {
  return [
    createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: CheckoutView,
    }),
  ];
}
