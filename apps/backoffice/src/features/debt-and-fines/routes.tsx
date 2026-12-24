import {
  canOpenAdministrativeCosts,
  canOpenDebtAndFines,
  canOpenWriteOffs,
  debtReportOptions,
  fineRoundOptions,
  writeOffOptions,
} from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { FileX2, HandCoins, Hourglass } from 'lucide-react';
import { preloadDetail } from '../../layouts/preload.pure';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import { parseDebtSearch, toDebtSearchParams } from './hooks/search.pure';
import { AdministrativeCostsView } from './views/AdministrativeCostsView';
import { AdministrativeCostsWizardView } from './views/AdministrativeCostsWizardView';
import { DebtAndFinesView } from './views/DebtAndFinesView';
import { FineRoundDetailView } from './views/FineRoundDetailView';
import { FineRoundWizardView } from './views/FineRoundWizardView';
import { ReportDetailView } from './views/ReportDetailView';
import { WriteOffDetailView } from './views/WriteOffDetailView';
import { WriteOffsView } from './views/WriteOffsView';

function validateSearch(raw: Record<string, unknown>) {
  return toDebtSearchParams(parseDebtSearch(raw));
}

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'debt-and-fines',
    domain: 'money-in',
    order: 3,
    to: '/debt-and-fines',
    labelKey: 'debt-and-fines.screens.debt-and-fines',
    icon: HandCoins,
    isAllowed: ({ can }) => canOpenDebtAndFines(can),
  },
  {
    id: 'write-offs',
    domain: 'money-in',
    order: 4,
    to: '/write-offs',
    labelKey: 'debt-and-fines.screens.write-offs',
    icon: FileX2,
    isAllowed: ({ can }) => canOpenWriteOffs(can),
  },
  {
    id: 'administrative-costs',
    domain: 'money-in',
    order: 5,
    to: '/administrative-costs',
    labelKey: 'debt-and-fines.screens.administrative-costs',
    icon: Hourglass,
    isAllowed: ({ can }) => canOpenAdministrativeCosts(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const debtAndFines = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/debt-and-fines',
    validateSearch,
    component: DebtAndFinesView,
  });

  const writeOffs = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/write-offs',
    validateSearch,
    component: WriteOffsView,
  });

  const administrativeCosts = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/administrative-costs',
    validateSearch,
    component: AdministrativeCostsView,
  });

  const wizard = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/debt-and-fines/fine-rounds/new',
    component: FineRoundWizardView,
  });

  const costsWizard = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/administrative-costs/new',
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
    path: '/write-offs/$writeOffId',
    loader: preloadDetail('writeOffId', (client, id) => client.prefetchQuery(writeOffOptions(id))),
    component: WriteOffDetailView,
  });

  const fineReport = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/debt-and-fines/reports/$reportId',
    loader: preloadDetail('reportId', (client, id) =>
      client.prefetchQuery(debtReportOptions('fines', id)),
    ),
    component: () => <ReportDetailView kind="fines" />,
  });

  const feeReport = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/administrative-costs/reports/$reportId',
    loader: preloadDetail('reportId', (client, id) =>
      client.prefetchQuery(debtReportOptions('administrativeCosts', id)),
    ),
    component: () => <ReportDetailView kind="administrativeCosts" />,
  });

  return {
    authenticated: [
      debtAndFines,
      writeOffs,
      administrativeCosts,
      wizard,
      costsWizard,
      round,
      writeOff,
      fineReport,
      feeReport,
    ],
  } as const satisfies BackofficeFeatureRoutes;
}

export type DebtAndFinesRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
