import { canOpenMemberPayouts, payoutRequestDetailOptions } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { Landmark } from 'lucide-react';
import { preloadDetail } from '../../layouts/preload.pure';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import {
  parseMemberPayoutsSearch,
  toMemberPayoutsSearchParams,
} from './hooks/member-payouts.pure';
import { MemberPayoutDetailView } from './views/MemberPayoutDetailView';
import { MemberPayoutsDirectoryView } from './views/MemberPayoutsDirectoryView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'member-payouts',
    domain: 'money-out',
    order: 1,
    to: '/member-payouts',
    labelKey: 'member-payouts.nav',
    icon: Landmark,
    isAllowed: ({ can }) => canOpenMemberPayouts(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const directory = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/member-payouts',
    validateSearch: (raw: Record<string, unknown>) =>
      toMemberPayoutsSearchParams(parseMemberPayoutsSearch(raw)),
    component: MemberPayoutsDirectoryView,
  });

  const detail = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/member-payouts/$payoutId',
    loader: preloadDetail('payoutId', (client, id) =>
      client.prefetchQuery(payoutRequestDetailOptions(id)),
    ),
    component: MemberPayoutDetailView,
  });

  return {
    authenticated: [directory, detail],
  } as const satisfies BackofficeFeatureRoutes;
}

export type MemberPayoutsRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
