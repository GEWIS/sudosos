import type {
  RunAdministrativeCostsResult,
  UserToInactiveAdministrativeCostResponse,
} from '@sudosos/api';
import { sumCents } from './debt.pure';

export interface CostsPlan {
  notificationUserIds: readonly number[];
  handoutUserIds: readonly number[];
  totalCents: number;
  feeCents: number;
}

export interface CostsOutcome {
  handout: { handedOutCount: number; skippedCount: number; totalCents: number } | null;
  notification: {
    requestedIds: readonly number[];
    notNotifiedIds: readonly number[] | null;
    failed: boolean;
    error?: unknown;
  } | null;
}

export function selectedCandidates(
  users: readonly UserToInactiveAdministrativeCostResponse[],
  excludedIds: ReadonlySet<number>,
): UserToInactiveAdministrativeCostResponse[] {
  return users.filter(({ id }) => !excludedIds.has(id));
}

export function costsOutcome(plan: CostsPlan, result: RunAdministrativeCostsResult): CostsOutcome {
  return {
    handout:
      plan.handoutUserIds.length === 0
        ? null
        : {
            handedOutCount: result.costs.length,
            skippedCount: plan.handoutUserIds.length - result.costs.length,
            totalCents: sumCents(result.costs.map(({ amount }) => amount)),
          },
    notification:
      plan.notificationUserIds.length === 0
        ? null
        : {
            requestedIds: plan.notificationUserIds,
            notNotifiedIds: result.notNotifiedIds,
            failed: result.notificationsFailed,
            error: result.notificationError,
          },
  };
}
