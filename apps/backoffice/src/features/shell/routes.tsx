import { createRoute } from '@tanstack/react-router';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeRouteTrees,
} from '../../route-trees';
import { BackofficeHomeView } from './views/BackofficeHomeView';
import { LoginView } from './views/LoginView';
import { TosGateView } from './views/TosGateView';

export function registerRoutes(trees: BackofficeRouteTrees) {
  const login = createRoute({
    getParentRoute: () => trees.guest,
    path: '/login',
    component: LoginView,
  });

  const tos = createRoute({
    getParentRoute: () => trees.preTos,
    path: '/tos',
    component: TosGateView,
  });

  const home = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/',
    component: BackofficeHomeView,
  });

  return {
    guest: [login],
    preTos: [tos],
    authenticated: [home],
  } as const satisfies BackofficeFeatureRoutes;
}

export type ShellRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
