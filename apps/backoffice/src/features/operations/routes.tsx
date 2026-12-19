import { canOpenOperations } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { Image as ImageIcon } from 'lucide-react';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import { parseBannerListSearch, toBannerSearchParams } from './hooks/banners.pure';
import { BannersView } from './views/BannersView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'banners',
    domain: 'operations',
    order: 1,
    to: '/operations/banners',
    labelKey: 'operations.banners.nav',
    icon: ImageIcon,
    isAllowed: ({ can }) => canOpenOperations(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const banners = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/operations/banners',
    validateSearch: (raw: Record<string, unknown>) =>
      toBannerSearchParams(parseBannerListSearch(raw)),
    component: BannersView,
  });

  return { authenticated: [banners] } as const satisfies BackofficeFeatureRoutes;
}

export type OperationsRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
