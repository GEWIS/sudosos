/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */

import type { Command } from 'commander';
import Config from '../../src/config';
import AuditLogEntry, { AuditEntityType } from '../../src/entity/audit/audit-log-entry';
import PayoutRequestPdf from '../../src/entity/file/payout-request-pdf';
import PayoutRequest from '../../src/entity/transactions/payout/payout-request';
import PayoutRequestStatus, { PayoutRequestState } from '../../src/entity/transactions/payout/payout-request-status';
import User from '../../src/entity/user/user';
import BalanceService from '../../src/service/balance-service';
import PayoutRequestService from '../../src/service/payout-request-service';
import UserService from '../../src/service/user-service';
import {
  emitJson,
  findScenarioActor,
  getUserBalanceCents,
  parseIntOption,
  setCreatedAt,
  withBackend,
} from './core';

const VALID_STATES: Record<string, PayoutRequestState> = {
  created: PayoutRequestState.CREATED,
  CREATED: PayoutRequestState.CREATED,
  approved: PayoutRequestState.APPROVED,
  APPROVED: PayoutRequestState.APPROVED,
  denied: PayoutRequestState.DENIED,
  DENIED: PayoutRequestState.DENIED,
  cancelled: PayoutRequestState.CANCELLED,
  CANCELLED: PayoutRequestState.CANCELLED,
};

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Backoffice member payouts fixtures require NODE_ENV=test');
  }
}

function parseState(raw: string): PayoutRequestState {
  const mapped = VALID_STATES[raw];
  if (!mapped) {
    throw new Error(`Invalid --state "${raw}". Expected created, approved, denied, or cancelled.`);
  }
  return mapped;
}

/** Backoffice member-payouts slice fixtures. */
export function register(program: Command): void {
  program
    .command('arrange-payout-request')
    .description('Create one or more PayoutRequests through PayoutRequestService and optionally transition them')
    .requiredOption('--for-user <userId>', 'Requester user ID')
    .option('--actor-user <userId>', 'Actor user ID for creation/status transition (defaults to scenario admin or requester)')
    .requiredOption('--amount <cents>', 'Requested amount in positive integer cents')
    .option('--bank-account-name <name>', 'Account holder name', 'B. van den Berg')
    .option('--bank-account-number <iban>', 'IBAN', 'NL22 ABNA 0528195913')
    .option('--state <state>', 'Target state: created|approved|denied|cancelled', 'created')
    .option('--created-at <iso>', 'Optional ISO timestamp to pin createdAt on the request and initial status')
    .option('--mark-requester-deleted', 'Mark the requester soft-deleted directly after creating a pending request (historical row test)')
    .option('--count <n>', 'Number of payout requests to create', '1')
    .action(async (opts: {
      forUser: string;
      actorUser?: string;
      amount: string;
      bankAccountName: string;
      bankAccountNumber: string;
      state: string;
      createdAt?: string;
      markRequesterDeleted?: boolean;
      count: string;
    }) => {
      requireTest();
      const forId = parseIntOption(opts.forUser, '--for-user');
      const actorId = opts.actorUser ? parseIntOption(opts.actorUser, '--actor-user') : undefined;
      const amountCents = parseIntOption(opts.amount, '--amount');
      const targetState = parseState(opts.state);
      const count = parseIntOption(opts.count, '--count');
      const pinnedDate = opts.createdAt ? new Date(opts.createdAt) : undefined;
      if (pinnedDate && Number.isNaN(pinnedDate.getTime())) {
        throw new Error(`Invalid --created-at "${opts.createdAt}".`);
      }

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const requester = await manager.findOne(User, UserService.getOptions({ id: forId }));
        if (!requester) throw new Error(`Requester user ${forId} not found.`);

        const actor = actorId !== undefined
          ? await manager.findOne(User, UserService.getOptions({ id: actorId }))
          : await findScenarioActor(manager);
        if (!actor) throw new Error(`Actor user ${actorId ?? 'default'} not found.`);

        const service = new PayoutRequestService(manager);
        const createdIds: number[] = [];
        let lastResponse: ReturnType<typeof PayoutRequestService.asPayoutRequestResponse> | undefined;

        for (let idx = 0; idx < count; idx += 1) {
          let pr = await service.createPayoutRequest(
            {
              forId,
              amount: { amount: amountCents, currency: 'EUR', precision: 2 },
              bankAccountName: opts.bankAccountName,
              bankAccountNumber: opts.bankAccountNumber,
            },
            requester,
          );

          if (pinnedDate) {
            const stepDate = new Date(pinnedDate.getTime() + idx * 1000);
            await setCreatedAt(manager, PayoutRequest, pr.id, stepDate);
            for (const st of pr.payoutRequestStatus) {
              await setCreatedAt(manager, PayoutRequestStatus, st.id, stepDate);
            }
          }

          if (targetState !== PayoutRequestState.CREATED) {
            const transitionActor = targetState === PayoutRequestState.CANCELLED ? requester : actor;
            pr = await service.updateStatus(pr.id, targetState, transitionActor);
            if (pinnedDate) {
              const stepDate = new Date(pinnedDate.getTime() + idx * 1000 + 500);
              const latest = pr.payoutRequestStatus.find((s) => s.state === targetState);
              if (latest) {
                await setCreatedAt(manager, PayoutRequestStatus, latest.id, stepDate);
              }
            }
            if (targetState === PayoutRequestState.APPROVED) {
              await new BalanceService(manager).updateBalances({ ids: [forId] });
            }
          }

          if (opts.markRequesterDeleted) {
            await manager.update(User, { id: forId }, { deleted: true, active: false });
          }

          const refreshed = await service.getSinglePayoutRequest(pr.id);
          if (!refreshed) throw new Error(`PayoutRequest ${pr.id} disappeared after arrangement.`);
          createdIds.push(refreshed.id);
          lastResponse = PayoutRequestService.asPayoutRequestResponse(refreshed);
        }

        return {
          ok: true,
          ids: createdIds,
          payoutRequest: lastResponse,
          requesterBalanceCents: await getUserBalanceCents(manager, forId),
        };
      });
      emitJson(result);
    });

  program
    .command('transition-payout-request')
    .description('Transition an existing PayoutRequest through PayoutRequestService.updateStatus')
    .requiredOption('--id <id>', 'PayoutRequest ID')
    .requiredOption('--state <state>', 'Target state: approved|denied|cancelled')
    .requiredOption('--actor-user <userId>', 'Actor user ID')
    .action(async (opts: { id: string; state: string; actorUser: string }) => {
      requireTest();
      const id = parseIntOption(opts.id, '--id');
      const actorId = parseIntOption(opts.actorUser, '--actor-user');
      const targetState = parseState(opts.state);

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const actor = await manager.findOne(User, UserService.getOptions({ id: actorId }));
        if (!actor) throw new Error(`Actor user ${actorId} not found.`);
        const updated = await new PayoutRequestService(manager).updateStatus(id, targetState, actor);
        if (targetState === PayoutRequestState.APPROVED) {
          await new BalanceService(manager).updateBalances({ ids: [updated.requestedBy.id] });
        }
        return {
          ok: true,
          payoutRequest: PayoutRequestService.asPayoutRequestResponse(updated),
          requesterBalanceCents: await getUserBalanceCents(manager, updated.requestedBy.id),
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-payout-request')
    .description('Inspect a PayoutRequest, its statuses, transfer, PDFs, requester balance, and audit entries')
    .requiredOption('--id <id>', 'PayoutRequest ID')
    .action(async (opts: { id: string }) => {
      requireTest();
      const id = parseIntOption(opts.id, '--id');

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const pr = await manager.findOne(PayoutRequest, {
          where: { id },
          relations: {
            requestedBy: true,
            approvedBy: true,
            transfer: true,
            payoutRequestStatus: { changedBy: true },
          },
        });
        if (!pr) {
          return {
            ok: true,
            found: false,
            payoutRequest: null as ReturnType<typeof PayoutRequestService.asPayoutRequestResponse> | null,
          };
        }
        const pdfCount = await manager.count(PayoutRequestPdf, {
          where: { payoutRequest: { id } },
        });
        const audits = await manager.find(AuditLogEntry, {
          where: { entityType: AuditEntityType.PAYOUT_REQUEST, entityId: String(id) },
          order: { id: 'ASC' },
        });
        const response = PayoutRequestService.asPayoutRequestResponse(pr);
        return {
          ok: true,
          found: true,
          payoutRequest: response,
          transferId: pr.transfer?.id ?? null,
          transferAmountCents: pr.transfer?.amountInclVat.getAmount() ?? null,
          transferDescription: pr.transfer?.description ?? null,
          requesterBalanceCents: await getUserBalanceCents(manager, pr.requestedBy.id),
          pdfCount,
          auditActions: audits.map((entry) => entry.action),
        };
      });
      emitJson(result);
    });
}
