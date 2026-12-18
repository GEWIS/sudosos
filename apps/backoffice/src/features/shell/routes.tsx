import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import type { BackofficeRouteTrees, FeatureRoutes } from '../../route-trees';
import { HomeView } from './views/HomeView';
import { NotFoundView } from './views/NotFoundView';

const LoginView = lazyRouteComponent(() => import('./views/LoginView'), 'LoginView');

export function registerRoutes(trees: BackofficeRouteTrees) {
  const login = createRoute({
    getParentRoute: () => trees.guest,
    path: '/login',
    component: LoginView,
  });

  const home = createRoute({
    getParentRoute: () => trees.signedIn,
    path: '/',
    component: HomeView,
  });

  const notFound = createRoute({
    getParentRoute: () => trees.signedIn,
    path: '$',
    component: NotFoundView,
  });

  return {
    guest: [login],
    signedIn: [home, notFound],
  } as const satisfies FeatureRoutes;
}
