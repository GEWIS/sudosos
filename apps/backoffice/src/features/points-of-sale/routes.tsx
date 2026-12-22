import { canOpenPointsOfSale, pointOfSaleDetailOptions } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { Store } from 'lucide-react';
import { preloadDetail } from '../../layouts/preload.pure';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import {
  parsePosDetailSearch,
  parsePosSearch,
  toPosDetailSearchParams,
  toPosSearchParams,
} from './hooks/pos.pure';
import { PointOfSaleDetailView } from './views/PointOfSaleDetailView';
import { PointsOfSaleView } from './views/PointsOfSaleView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'points-of-sale',
    domain: 'catalog',
    order: 2,
    to: '/points-of-sale',
    labelKey: 'points-of-sale.nav',
    icon: Store,
    isAllowed: ({ can }) => canOpenPointsOfSale(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const directory = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/points-of-sale',
    validateSearch: (raw: Record<string, unknown>) => toPosSearchParams(parsePosSearch(raw)),
    component: PointsOfSaleView,
  });

  const detail = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/points-of-sale/$posId',
    validateSearch: (raw: Record<string, unknown>) =>
      toPosDetailSearchParams(parsePosDetailSearch(raw)),
    loader: preloadDetail('posId', (client, id) => client.prefetchQuery(pointOfSaleDetailOptions(id))),
    component: PointOfSaleDetailView,
  });

  return {
    authenticated: [directory, detail],
  } as const satisfies BackofficeFeatureRoutes;
}

export type PointsOfSaleRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
