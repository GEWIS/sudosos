import { canOpenInvoices } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { ReceiptText } from 'lucide-react';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import {
  parseInvoiceCreateSearch,
  parseInvoiceDetailSearch,
  parseInvoicesSearch,
  toInvoiceCreateSearchParams,
  toInvoiceDetailSearchParams,
  toInvoicesSearchParams,
} from './hooks/search.pure';
import { InvoiceCreateView } from './views/InvoiceCreateView';
import { InvoiceDetailView } from './views/InvoiceDetailView';
import { InvoicesDirectoryView } from './views/InvoicesDirectoryView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'invoices',
    domain: 'money-in',
    order: 1,
    to: '/invoices',
    labelKey: 'invoices.nav',
    icon: ReceiptText,
    isAllowed: ({ can }) => canOpenInvoices(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const invoicesDirectory = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/invoices',
    validateSearch: (raw: Record<string, unknown>) =>
      toInvoicesSearchParams(parseInvoicesSearch(raw)),
    component: InvoicesDirectoryView,
  });

  const invoiceCreate = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/invoices/new',
    validateSearch: (raw: Record<string, unknown>) =>
      toInvoiceCreateSearchParams(parseInvoiceCreateSearch(raw)),
    component: InvoiceCreateView,
  });

  const invoiceDetail = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/invoices/$invoiceId',
    validateSearch: (raw: Record<string, unknown>) =>
      toInvoiceDetailSearchParams(parseInvoiceDetailSearch(raw)),
    component: InvoiceDetailView,
  });

  return {
    authenticated: [invoicesDirectory, invoiceCreate, invoiceDetail],
  } as const satisfies BackofficeFeatureRoutes;
}

export type InvoicesRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
