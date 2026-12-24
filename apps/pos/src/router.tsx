import {
  createRootRoute,
  createRouter,
  Outlet,
  type AnyRootRoute,
  type AnyRoute,
} from '@tanstack/react-router';

interface FeatureRouteModule {
  registerRoutes: (rootRoute: AnyRootRoute) => AnyRoute[];
}

const featureRouteModules = import.meta.glob<FeatureRouteModule>('./features/*/routes.tsx', {
  eager: true,
});

function RootLayout() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Outlet />
    </div>
  );
}

const rootRoute = createRootRoute({
  component: RootLayout,
});

const featureRoutes = Object.values(featureRouteModules).flatMap((mod) =>
  mod.registerRoutes(rootRoute),
);

const routeTree = rootRoute.addChildren(featureRoutes);

export const router = createRouter({ routeTree, basepath: import.meta.env.BASE_URL });
