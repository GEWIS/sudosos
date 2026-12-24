import type { CanCheck, DebtReportKind } from '@sudosos/api';

export const DEBT_SCREEN_TABS = {
  'debt-and-fines': ['debtors', 'rounds', 'reports'],
  'write-offs': ['inactive', 'history'],
  'administrative-costs': ['handed-out', 'reports'],
} as const;
export type DebtScreen = keyof typeof DEBT_SCREEN_TABS;
export type DebtTab = (typeof DEBT_SCREEN_TABS)[DebtScreen][number];

export const DEBT_SCREEN_ROUTE = {
  'debt-and-fines': '/debt-and-fines',
  'write-offs': '/write-offs',
  'administrative-costs': '/administrative-costs',
} as const satisfies Record<DebtScreen, string>;

export const REPORT_ENTITY = {
  fines: 'Fine',
  administrativeCosts: 'InactiveAdministrativeCost',
} as const satisfies Record<DebtReportKind, string>;

export const REPORT_SCREEN = {
  fines: 'debt-and-fines',
  administrativeCosts: 'administrative-costs',
} as const satisfies Record<DebtReportKind, DebtScreen>;

export function availableDebtTabs(screen: DebtScreen, can: CanCheck): DebtTab[] {
  const balances = can('get', 'all', 'Balance', '*');
  const fines = can('get', 'all', 'Fine', '*');
  const writeOffs = can('get', 'all', 'WriteOff', '*');
  const costs = can('get', 'all', 'InactiveAdministrativeCost', '*');
  const gates: Record<DebtScreen, Partial<Record<DebtTab, boolean>>> = {
    'debt-and-fines': { debtors: balances, rounds: fines, reports: fines },
    'write-offs': { inactive: writeOffs && balances, history: writeOffs },
    'administrative-costs': { 'handed-out': costs, reports: costs },
  };
  const tabs: readonly DebtTab[] = DEBT_SCREEN_TABS[screen];
  return tabs.filter((tab) => gates[screen][tab]);
}

function canRunRound(can: CanCheck, entity: string): boolean {
  return (['get', 'create', 'notify'] as const).every((action) => can(action, 'all', entity, '*'));
}

export function canStartFineRound(can: CanCheck): boolean {
  return canRunRound(can, 'Fine');
}

export function canRunAdministrativeCosts(can: CanCheck): boolean {
  return canRunRound(can, 'InactiveAdministrativeCost');
}
