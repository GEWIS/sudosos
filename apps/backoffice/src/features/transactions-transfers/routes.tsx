import { canOpenTransactionsTransfers } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { ArrowLeftRight } from 'lucide-react';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import { parseTransactionsTransfersSearch } from './hooks/searchParams.pure';
import { TransactionDetailView } from './views/TransactionDetailView';
import { TransactionsTransfersView } from './views/TransactionsTransfersView';
import { TransferDetailView } from './views/TransferDetailView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'transactions-transfers',
    domain: 'ledger',
    order: 5,
    to: '/transactions-transfers',
    labelKey: 'transactions-transfers.nav',
    icon: ArrowLeftRight,
    isAllowed: ({ can }) => canOpenTransactionsTransfers(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const workspace = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/transactions-transfers',
    validateSearch: (raw: Record<string, unknown>) => parseTransactionsTransfersSearch(raw),
    component: TransactionsTransfersView,
  });

  const transactionDetail = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/transactions-transfers/transactions/$transactionId',
    component: TransactionDetailView,
  });

  const transferDetail = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/transactions-transfers/transfers/$transferId',
    component: TransferDetailView,
  });

  return {
    authenticated: [workspace, transactionDetail, transferDetail],
  } as const satisfies BackofficeFeatureRoutes;
}

export type TransactionsTransfersRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
