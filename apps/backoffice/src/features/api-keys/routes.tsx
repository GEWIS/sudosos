import { canOpenApiKeys } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { Webhook } from 'lucide-react';
import type {
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import { ApiKeysView } from './views/ApiKeysView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'api-keys',
    domain: 'people',
    order: 3,
    to: '/api-keys',
    labelKey: 'api-keys.nav',
    icon: Webhook,
    isAllowed: ({ can }) => canOpenApiKeys(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const apiKeys = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/api-keys',
    component: ApiKeysView,
  });

  return { authenticated: [apiKeys] } as const satisfies BackofficeFeatureRoutes;
}
