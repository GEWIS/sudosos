import { canOpenFinancialReporting } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { Landmark } from 'lucide-react';
import { amsterdamDayOf } from '../../lib/period.pure';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import { parseFinancialReportingSearch, toFinancialReportingParams } from './hooks/search.pure';
import { FinancialReportingView } from './views/FinancialReportingView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'financial-reporting',
    domain: 'ledger',
    order: 6,
    to: '/financial-reporting',
    labelKey: 'financial-reporting.nav',
    icon: Landmark,
    isAllowed: ({ can }) => canOpenFinancialReporting(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const workspace = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/financial-reporting',
    validateSearch: (raw: Record<string, unknown>) => {
      const today = amsterdamDayOf(new Date())!;
      return toFinancialReportingParams(parseFinancialReportingSearch(raw, today), today);
    },
    component: FinancialReportingView,
  });

  return { authenticated: [workspace] } as const satisfies BackofficeFeatureRoutes;
}

export type FinancialReportingRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
