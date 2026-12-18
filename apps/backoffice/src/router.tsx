import { createSudososQueryClient, type QueryClient } from '@sudosos/api';
import { createRouter, type RouterHistory } from '@tanstack/react-router';
import { BACKOFFICE_BASEPATH } from './layouts/route-access.pure';
import { assembleRouteTree, createRouteTrees, type FeatureRouteModule } from './route-trees';

const featureRouteModules = import.meta.glob<FeatureRouteModule>('./features/*/routes.tsx', {
  eager: true,
});

export interface CreateBackofficeRouterOptions {
  history?: RouterHistory;
  queryClient?: QueryClient;
}

export function createBackofficeRouter(options?: CreateBackofficeRouterOptions) {
  const trees = createRouteTrees();
  const featureRoutes = Object.values(featureRouteModules).map((mod) => mod.registerRoutes(trees));

  return createRouter({
    routeTree: assembleRouteTree(trees, {
      guest: featureRoutes.flatMap((routes) => routes.guest ?? []),
      signedIn: featureRoutes.flatMap((routes) => routes.signedIn ?? []),
    }),
    basepath: BACKOFFICE_BASEPATH,
    history: options?.history,
    context: {
      session: undefined!,
      queryClient: options?.queryClient ?? createSudososQueryClient(),
    },
  });
}
