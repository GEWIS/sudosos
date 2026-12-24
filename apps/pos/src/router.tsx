import {
  createRootRoute,
  createRouter,
  type AnyRootRoute,
  type AnyRoute,
} from '@tanstack/react-router';
import { TillLayout } from './layouts/TillLayout';

interface FeatureRouteModule {
  registerRoutes: (rootRoute: AnyRootRoute) => AnyRoute[];
}

const featureRouteModules = import.meta.glob<FeatureRouteModule>('./features/*/routes.tsx', {
  eager: true,
});

const rootRoute = createRootRoute({
  component: TillLayout,
});

const featureRoutes = Object.values(featureRouteModules).flatMap((mod) =>
  mod.registerRoutes(rootRoute),
);

const routeTree = rootRoute.addChildren(featureRoutes);

export const router = createRouter({ routeTree, basepath: import.meta.env.BASE_URL });
