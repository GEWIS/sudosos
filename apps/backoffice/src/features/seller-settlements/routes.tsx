import { canOpenSellerSettlements, sellerPayoutDetailOptions } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { HandCoins } from 'lucide-react';
import { preloadDetail } from '../../layouts/preload.pure';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import {
  parseNewSettlementSearch,
  parseSellerSettlementsSearch,
  parseSettlementDetailSearch,
  toSellerSettlementsSearchParams,
  toSettlementDetailSearchParams,
} from './hooks/seller-settlements.pure';
import { CreateSellerSettlementView } from './views/CreateSellerSettlementView';
import { SellerSettlementDetailView } from './views/SellerSettlementDetailView';
import { SellerSettlementsDirectoryView } from './views/SellerSettlementsDirectoryView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'seller-settlements',
    domain: 'money-out',
    order: 2,
    to: '/seller-settlements',
    labelKey: 'seller-settlements.nav',
    icon: HandCoins,
    isAllowed: ({ can }) => canOpenSellerSettlements(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const directory = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/seller-settlements',
    validateSearch: (raw: Record<string, unknown>) =>
      toSellerSettlementsSearchParams(parseSellerSettlementsSearch(raw)),
    component: SellerSettlementsDirectoryView,
  });

  const create = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/seller-settlements/new',
    validateSearch: (raw: Record<string, unknown>) => parseNewSettlementSearch(raw),
    component: CreateSellerSettlementView,
  });

  const detail = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/seller-settlements/$settlementId',
    validateSearch: (raw: Record<string, unknown>) =>
      toSettlementDetailSearchParams(parseSettlementDetailSearch(raw)),
    loader: preloadDetail('settlementId', (client, id) =>
      client.prefetchQuery(sellerPayoutDetailOptions(id)),
    ),
    component: SellerSettlementDetailView,
  });

  return {
    authenticated: [directory, create, detail],
  } as const satisfies BackofficeFeatureRoutes;
}

export type SellerSettlementsRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
