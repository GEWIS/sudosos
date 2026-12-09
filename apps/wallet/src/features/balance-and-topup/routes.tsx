import { createRoute, type AnyRootRoute } from '@tanstack/react-router';
import { BalanceAndTopupView } from './views/BalanceAndTopupView';

export function registerRoutes(rootRoute: AnyRootRoute) {
  return [
    createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: BalanceAndTopupView,
    }),
  ];
}
