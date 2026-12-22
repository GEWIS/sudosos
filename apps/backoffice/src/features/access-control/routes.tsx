import { canOpenAccessControl, roleDetailOptions } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { KeyRound } from 'lucide-react';
import { preloadDetail } from '../../layouts/preload.pure';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import {
  parseRoleDetailSearch,
  parseRolesListSearch,
  toRoleDetailSearchParams,
  toRolesListSearchParams,
} from './hooks/search.pure';
import { RoleDetailView } from './views/RoleDetailView';
import { RolesListView } from './views/RolesListView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'access-control',
    domain: 'people',
    order: 2,
    to: '/access-control',
    labelKey: 'access-control.nav',
    icon: KeyRound,
    isAllowed: ({ can }) => canOpenAccessControl(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const rolesList = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/access-control',
    validateSearch: (raw: Record<string, unknown>) =>
      toRolesListSearchParams(parseRolesListSearch(raw)),
    component: RolesListView,
  });

  const roleDetail = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/access-control/roles/$roleId',
    validateSearch: (raw: Record<string, unknown>) =>
      toRoleDetailSearchParams(parseRoleDetailSearch(raw)),
    loader: preloadDetail('roleId', (client, id) => client.prefetchQuery(roleDetailOptions(id))),
    component: RoleDetailView,
  });

  return {
    authenticated: [rolesList, roleDetail],
  } as const satisfies BackofficeFeatureRoutes;
}

export type AccessControlRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
