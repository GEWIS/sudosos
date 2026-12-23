import { canOpenPaymentRequests, paymentRequestDetailOptions } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { HandCoins } from 'lucide-react';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import { parsePaymentRequestsSearch, toSearchParams } from './hooks/payment-requests.pure';
import { PaymentRequestDetailView } from './views/PaymentRequestDetailView';
import { PaymentRequestsDirectoryView } from './views/PaymentRequestsDirectoryView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'payment-requests',
    domain: 'money-in',
    order: 2,
    to: '/payment-requests',
    labelKey: 'payment-requests.nav',
    icon: HandCoins,
    isAllowed: ({ can }) => canOpenPaymentRequests(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const directory = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/payment-requests',
    validateSearch: (raw: Record<string, unknown>) =>
      toSearchParams(parsePaymentRequestsSearch(raw)),
    component: PaymentRequestsDirectoryView,
  });

  const detail = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/payment-requests/$uuid',
    loader: ({ cause, context, params }) => {
      if (cause !== 'preload') return;
      void context.queryClient.prefetchQuery(paymentRequestDetailOptions(params.uuid));
    },
    component: PaymentRequestDetailView,
  });

  return {
    authenticated: [directory, detail],
  } as const satisfies BackofficeFeatureRoutes;
}

export type PaymentRequestsRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
