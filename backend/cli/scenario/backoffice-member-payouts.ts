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

import * as fs from 'node:fs';
import type { Command } from 'commander';
import dinero from 'dinero.js';
import Stripe from 'stripe';
import type { EntityManager } from 'typeorm';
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

/**
 * The real Stripe SDK would call Stripe to cancel unpaid top-ups and payment links. Answer like
 * `e2e/fixtures/stripe.cjs` does for the backend of `pnpm verify`, with the same list of payments that are being processed.
 */
function stubStripeCancellation(): void {
  const sdk = Stripe as unknown as { resources: { PaymentIntents: { prototype: Record<string, unknown> } } };
  const intents = sdk.resources.PaymentIntents.prototype;
  intents.retrieve = async (id: string) => {
    const file = process.env.VERIFY_STRIPE_PROCESSING_FILE;
    const processing = Boolean(file) && fs.existsSync(file)
      && fs.readFileSync(file, 'utf8').split('\n').includes(id);
    return { id, status: processing ? 'processing' : 'requires_payment_method' };
  };
  intents.cancel = async (id: string) => ({ id, status: 'canceled' });
}

async function requireUser(manager: EntityManager, id: number): Promise<User> {
  const user = await manager.findOne(User, UserService.getOptions({ id }));
  if (!user) throw new Error(`User ${id} not found.`);
  return user;
}

/** Change the state like the API does. An approval sends `seenAmountCents`, by default the current balance. */
async function transition(
  manager: EntityManager, id: number, state: PayoutRequestState, actor: User, seenAmountCents?: number,
): Promise<PayoutRequest> {
  const service = new PayoutRequestService(manager);
  const current = await service.getSinglePayoutRequest(id);
  if (!current) throw new Error(`PayoutRequest ${id} not found.`);
  const seenAmount = seenAmountCents === undefined ? current.amount : dinero({ amount: seenAmountCents });
  const updated = await service.updateStatus(
    id, state, actor, state === PayoutRequestState.APPROVED ? seenAmount.toObject() : undefined,
  );
  if (state === PayoutRequestState.APPROVED) {
    await new BalanceService(manager).updateBalances({ ids: [updated.requestedBy.id] });
  }
  return updated;
}

/** Backoffice member-payouts slice fixtures. */
export function register(program: Command): void {
  program
    .command('arrange-payout-request')
    .description('Create a PayoutRequest for the full balance through PayoutRequestService and optionally transition it')
    .requiredOption('--for-user <userId>', 'Requester user ID')
    .option('--created-by <userId>', 'Who creates the request (defaults to the requester)')
    .option('--actor-user <userId>', 'Who approves or denies the request (defaults to the scenario admin)')
    .option('--bank-account-name <name>', 'Account holder name', 'B. van den Berg')
    .option('--bank-account-number <iban>', 'IBAN', 'NL22ABNA0528195913')
    .option('--state <state>', 'Target state: created|approved|denied|cancelled', 'created')
    .option('--created-at <iso>', 'Optional ISO timestamp to pin createdAt on the request and initial status')
    .option('--mark-requester-deleted', 'Mark the requester soft-deleted directly after creating a pending request (historical row test)')
    .option('--close-account', 'Approving the request also closes the account (only for a requester who did not accept the current terms)')
    .action(async (opts: {
      forUser: string;
      createdBy?: string;
      actorUser?: string;
      bankAccountName: string;
      bankAccountNumber: string;
      state: string;
      createdAt?: string;
      markRequesterDeleted?: boolean;
      closeAccount?: boolean;
    }) => {
      requireTest();
      const forId = parseIntOption(opts.forUser, '--for-user');
      const createdById = opts.createdBy ? parseIntOption(opts.createdBy, '--created-by') : forId;
      const actorId = opts.actorUser ? parseIntOption(opts.actorUser, '--actor-user') : undefined;
      const targetState = parseState(opts.state);
      const pinnedDate = opts.createdAt ? new Date(opts.createdAt) : undefined;
      if (pinnedDate && Number.isNaN(pinnedDate.getTime())) {
        throw new Error(`Invalid --created-at "${opts.createdAt}".`);
      }

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        stubStripeCancellation();
        const requester = await requireUser(manager, forId);
        const createdBy = await requireUser(manager, createdById);
        const actor = actorId !== undefined ? await requireUser(manager, actorId) : await findScenarioActor(manager);

        const service = new PayoutRequestService(manager);
        const { id, payoutRequestStatus } = await service.createPayoutRequest({
          forId,
          bankAccountName: opts.bankAccountName,
          bankAccountNumber: opts.bankAccountNumber,
          closeAccount: opts.closeAccount,
        }, createdBy);

        if (pinnedDate) {
          await setCreatedAt(manager, PayoutRequest, id, pinnedDate);
          for (const status of payoutRequestStatus) {
            await setCreatedAt(manager, PayoutRequestStatus, status.id, pinnedDate);
          }
        }

        if (targetState !== PayoutRequestState.CREATED) {
          const updated = await transition(
            manager, id, targetState, targetState === PayoutRequestState.CANCELLED ? requester : actor,
          );
          const latest = updated.payoutRequestStatus.find((status) => status.state === targetState);
          if (pinnedDate && latest) {
            await setCreatedAt(manager, PayoutRequestStatus, latest.id, new Date(pinnedDate.getTime() + 500));
          }
        }

        if (opts.markRequesterDeleted) {
          await manager.update(User, { id: forId }, { deleted: true, active: false });
        }

        const payoutRequest = await service.getSinglePayoutRequest(id);
        if (!payoutRequest) throw new Error(`PayoutRequest ${id} disappeared after arrangement.`);
        return {
          ok: true,
          id,
          payoutRequest: PayoutRequestService.asPayoutRequestResponse(payoutRequest),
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
    .option('--seen-amount <cents>', 'The amount the approver saw (defaults to the current balance)')
    .action(async (opts: { id: string; state: string; actorUser: string; seenAmount?: string }) => {
      requireTest();
      const id = parseIntOption(opts.id, '--id');
      const actorId = parseIntOption(opts.actorUser, '--actor-user');
      const targetState = parseState(opts.state);
      const seenAmountCents = opts.seenAmount ? parseIntOption(opts.seenAmount, '--seen-amount') : undefined;

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        stubStripeCancellation();
        const actor = await requireUser(manager, actorId);
        const updated = await transition(manager, id, targetState, actor, seenAmountCents);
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
    .description('Inspect a PayoutRequest, its statuses, transfer, PDFs, requester balance and account state, and audit entries')
    .requiredOption('--id <id>', 'PayoutRequest ID')
    .action(async (opts: { id: string }) => {
      requireTest();
      const id = parseIntOption(opts.id, '--id');

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const pr = await new PayoutRequestService(manager).getSinglePayoutRequest(id);
        if (!pr) {
          return {
            ok: true,
            found: false,
            payoutRequest: null as ReturnType<typeof PayoutRequestService.asPayoutRequestResponse> | null,
          };
        }
        const { transfer } = await manager.findOneOrFail(PayoutRequest, {
          where: { id }, relations: { transfer: true },
        });
        const pdfCount = await manager.count(PayoutRequestPdf, {
          where: { payoutRequest: { id } },
        });
        const audits = await manager.find(AuditLogEntry, {
          where: { entityType: AuditEntityType.PAYOUT_REQUEST, entityId: String(id) },
          order: { id: 'ASC' },
        });
        return {
          ok: true,
          found: true,
          payoutRequest: PayoutRequestService.asPayoutRequestResponse(pr),
          transferId: transfer?.id ?? null,
          transferAmountCents: transfer?.amountInclVat.getAmount() ?? null,
          transferDescription: transfer?.description ?? null,
          requesterBalanceCents: await getUserBalanceCents(manager, pr.requestedBy.id),
          requesterActive: pr.requestedBy.active,
          requesterDeleted: pr.requestedBy.deleted,
          closeAccount: pr.closeAccount,
          pdfCount,
          auditActions: audits.map((entry) => entry.action),
        };
      });
      emitJson(result);
    });
}
