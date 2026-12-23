import type { CanCheck, DebtReportKind } from '@sudosos/api';

export const DEBT_TABS = ['fines', 'write-offs', 'administrative-costs'] as const;
export type DebtTab = (typeof DEBT_TABS)[number];

export const REPORT_ENTITY = {
  fines: 'Fine',
  administrativeCosts: 'InactiveAdministrativeCost',
} as const satisfies Record<DebtReportKind, string>;

export const REPORT_TAB = {
  fines: 'fines',
  administrativeCosts: 'administrative-costs',
} as const satisfies Record<DebtReportKind, DebtTab>;

export function availableDebtTabs(can: CanCheck): DebtTab[] {
  const gates: Record<DebtTab, boolean> = {
    fines: can('get', 'all', 'Balance', '*') || can('get', 'all', 'Fine', '*'),
    'write-offs': can('get', 'all', 'WriteOff', '*'),
    'administrative-costs': can('get', 'all', 'InactiveAdministrativeCost', '*'),
  };
  return DEBT_TABS.filter((tab) => gates[tab]);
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
