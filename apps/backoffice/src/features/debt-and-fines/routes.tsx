import {
  canOpenDebtAndFines,
  debtReportOptions,
  fineRoundOptions,
  writeOffOptions,
} from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { HandCoins } from 'lucide-react';
import { preloadDetail } from '../../layouts/preload.pure';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import { parseDebtSearch, toDebtSearchParams } from './hooks/search.pure';
import { AdministrativeCostsWizardView } from './views/AdministrativeCostsWizardView';
import { DebtAndFinesView } from './views/DebtAndFinesView';
import { FineRoundDetailView } from './views/FineRoundDetailView';
import { FineRoundWizardView } from './views/FineRoundWizardView';
import { ReportDetailView } from './views/ReportDetailView';
import { WriteOffDetailView } from './views/WriteOffDetailView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'debt-and-fines',
    domain: 'money-in',
    order: 3,
    to: '/debt-and-fines',
    labelKey: 'debt-and-fines.nav',
    icon: HandCoins,
    isAllowed: ({ can }) => canOpenDebtAndFines(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const workspace = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/debt-and-fines',
    validateSearch: (raw: Record<string, unknown>) => toDebtSearchParams(parseDebtSearch(raw)),
    component: DebtAndFinesView,
  });

  const wizard = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/debt-and-fines/fine-rounds/new',
    component: FineRoundWizardView,
  });

  const costsWizard = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/debt-and-fines/administrative-costs/new',
    component: AdministrativeCostsWizardView,
  });

  const round = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/debt-and-fines/fine-rounds/$handoutId',
    loader: preloadDetail('handoutId', (client, id) => client.prefetchQuery(fineRoundOptions(id))),
    component: FineRoundDetailView,
  });

  const writeOff = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/debt-and-fines/write-offs/$writeOffId',
    loader: preloadDetail('writeOffId', (client, id) => client.prefetchQuery(writeOffOptions(id))),
    component: WriteOffDetailView,
  });

  const fineReport = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/debt-and-fines/reports/fines/$reportId',
    loader: preloadDetail('reportId', (client, id) =>
      client.prefetchQuery(debtReportOptions('fines', id)),
    ),
    component: () => <ReportDetailView kind="fines" />,
  });

  const feeReport = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/debt-and-fines/reports/administrative-costs/$reportId',
    loader: preloadDetail('reportId', (client, id) =>
      client.prefetchQuery(debtReportOptions('administrativeCosts', id)),
    ),
    component: () => <ReportDetailView kind="administrativeCosts" />,
  });

  return {
    authenticated: [workspace, wizard, costsWizard, round, writeOff, fineReport, feeReport],
  } as const satisfies BackofficeFeatureRoutes;
}

export type DebtAndFinesRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
