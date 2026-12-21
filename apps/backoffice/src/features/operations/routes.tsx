import { canOpenServerSettings } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { Image as ImageIcon, Settings } from 'lucide-react';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import { parseBannerListSearch, toBannerSearchParams } from './hooks/banners.pure';
import { BannersView } from './views/BannersView';
import { ServerSettingsView } from './views/ServerSettingsView';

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

  return { authenticated: [banners, serverSettings] } as const satisfies BackofficeFeatureRoutes;
}

export type OperationsRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
