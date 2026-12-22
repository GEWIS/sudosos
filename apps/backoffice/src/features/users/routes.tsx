import { canOpenUsers, userDetailOptions } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { Users } from 'lucide-react';
import { preloadDetail } from '../../layouts/preload.pure';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import {
  parseUserDetailSearch,
  parseUsersSearch,
  toUserDetailSearchParams,
  toUsersSearchParams,
} from './hooks/users.pure';
import { UserDetailView } from './views/UserDetailView';
import { UsersDirectoryView } from './views/UsersDirectoryView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'users',
    domain: 'people',
    order: 1,
    to: '/users',
    labelKey: 'users.nav',
    icon: Users,
    isAllowed: ({ can }) => canOpenUsers(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const usersDirectory = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/users',
    validateSearch: (raw: Record<string, unknown>) => toUsersSearchParams(parseUsersSearch(raw)),
    component: UsersDirectoryView,
  });

  const userDetail = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/users/$userId',
    validateSearch: (raw: Record<string, unknown>) =>
      toUserDetailSearchParams(parseUserDetailSearch(raw)),
    loader: preloadDetail('userId', (client, id) => client.prefetchQuery(userDetailOptions(id))),
    component: UserDetailView,
  });

  return {
    authenticated: [usersDirectory, userDetail],
  } as const satisfies BackofficeFeatureRoutes;
}

export type UsersRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
