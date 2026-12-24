import { canOpenAuditLog } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { ScrollText } from 'lucide-react';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import { parseAuditLogSearch, toSearchParams } from './hooks/search.pure';
import { AuditLogView } from './views/AuditLogView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'audit-log',
    domain: 'operations',
    order: 4,
    to: '/audit-log',
    labelKey: 'audit-log.nav',
    icon: ScrollText,
    isAllowed: ({ can }) => canOpenAuditLog(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const auditLog = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/audit-log',
    validateSearch: (raw: Record<string, unknown>) => toSearchParams(parseAuditLogSearch(raw)),
    component: AuditLogView,
  });

  return { authenticated: [auditLog] } as const satisfies BackofficeFeatureRoutes;
}

export type AuditLogRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
