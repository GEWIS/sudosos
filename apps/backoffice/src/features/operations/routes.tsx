import { canOpenTasks, canOpenServerSettings, canPreviewUserSync } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { ListChecks, Image as ImageIcon, RefreshCw, Settings } from 'lucide-react';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import { parseBannerListSearch, toBannerSearchParams } from './hooks/banners.pure';
import { BannersView } from './views/BannersView';
import { ServerSettingsView } from './views/ServerSettingsView';
import { parseTaskSearch, parsePreviewSearch } from './hooks/tasks.pure';
import { TasksView } from './views/TasksView';
import { UserSyncView } from './views/UserSyncView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'banners',
    domain: 'operations',
    order: 1,
    to: '/operations/banners',
    labelKey: 'operations.banners.nav',
    icon: ImageIcon,
    isAllowed: ({ can }) => can('get', 'all', 'Banner', '*'),
  },
  {
    id: 'server-settings',
    domain: 'operations',
    order: 2,
    to: '/operations/server-settings',
    labelKey: 'operations.serverSettings.nav',
    icon: Settings,
    isAllowed: ({ can }) => canOpenServerSettings(can),
  },
  {
    id: 'user-sync',
    domain: 'operations',
    order: 3,
    to: '/operations/user-sync',
    labelKey: 'operations.userSync.nav',
    icon: RefreshCw,
    isAllowed: ({ can }) => canPreviewUserSync(can),
  },
  {
    id: 'tasks',
    domain: 'operations',
    order: 5,
    to: '/operations/tasks',
    labelKey: 'operations.tasks.title',
    icon: ListChecks,
    isAllowed: ({ can }) => canOpenTasks(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const banners = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/operations/banners',
    validateSearch: (raw: Record<string, unknown>) => toBannerSearchParams(parseBannerListSearch(raw)),
    component: BannersView,
  });
  const serverSettings = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/operations/server-settings',
    component: ServerSettingsView,
  });
  const userSync = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/operations/user-sync',
    validateSearch: parsePreviewSearch,
    component: UserSyncView,
  });
  const tasks = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/operations/tasks',
    validateSearch: parseTaskSearch,
    component: TasksView,
  });

  return { authenticated: [banners, serverSettings, userSync, tasks] } as const satisfies BackofficeFeatureRoutes;
}

export type OperationsRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
