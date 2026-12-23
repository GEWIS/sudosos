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
import dinero from 'dinero.js';
import type { EntityManager } from 'typeorm';
import AuditLogEntry, { AuditEntityType } from '../../src/entity/audit/audit-log-entry';
import PaymentRequest from '../../src/entity/payment-request/payment-request';
import PaymentRequestAttempt from '../../src/entity/payment-request/payment-request-attempt';
import Transfer from '../../src/entity/transactions/transfer';
import BalanceService from '../../src/service/balance-service';
import PaymentRequestService from '../../src/service/payment-request-service';
import TransferService from '../../src/service/transfer-service';
import UserService from '../../src/service/user-service';
import { emitJson, parseIntOption, setCreatedAt, withBackend } from './core';

const STATES = ['pending', 'expired', 'cancelled', 'paid-online', 'paid-marked'] as const;
type State = (typeof STATES)[number];

function parseState(value: string): State {
  const state = STATES.find((candidate) => candidate === value);
  if (!state) throw new Error(`--state must be one of ${STATES.join(', ')} (received "${value}").`);
  return state;
}

async function requireUser(userId: number) {
  const user = await new UserService().getSingleUser(userId);
  if (!user) throw new Error(`User ${userId} not found.`);
  return user;
}

async function applyState(
  manager: EntityManager,
  id: string,
  state: State,
  actorId: number,
  reason: string,
): Promise<PaymentRequest> {
  const service = new PaymentRequestService(manager);
  const request = await service.getPaymentRequest(id);
  if (!request) throw new Error(`Payment request ${id} not found.`);
  if (state === 'cancelled') {
    await service.cancelPaymentRequest(request, await requireUser(actorId));
  } else if (state === 'paid-marked') {
    await service.markFulfilledExternally(request, reason, await requireUser(actorId));
  } else if (state === 'paid-online') {
    await new TransferService(manager).createTransfer({
      amount: request.amount.toObject(),
      toId: request.for.id,
      fromId: undefined,
      description: `pi_scenario_${id}`,
    }, request);
    await service.markPaid(request);
  } else if (state === 'expired') {
    await manager.update(PaymentRequest, id, { expiresAt: new Date(Date.now() - 60_000) });
  }
  return (await service.getPaymentRequest(id))!;
}

/** Payment requests. */
export function register(program: Command): void {
  program
    .command('arrange-payment-request')
    .description('Create a PaymentRequest through PaymentRequestService and bring it into a state')
    .requiredOption('--for-user <userId>', 'Beneficiary user ID')
    .option('--created-by <userId>', 'Creator user ID (defaults to beneficiary)')
    .requiredOption('--amount <cents>', 'Fixed amount in positive integer cents')
    .option('--expires-hours <hours>', 'Hours until expiry', '24')
    .option('--expires-seconds <seconds>', 'Seconds until expiry, overrides --expires-hours')
    .option('--description <text>', 'Optional description', 'Scenario payment request')
    .option('--state <state>', STATES.join('|'), 'pending')
    .option('--actor-user <userId>', 'Who cancels or marks paid (defaults to the creator)')
    .option('--reason <text>', 'Reason for paid-marked', 'Scenario bank transfer')
    .option('--created-at <iso>', 'Override the creation time')
    .action(async (opts: {
      forUser: string;
      createdBy?: string;
      amount: string;
      expiresHours: string;
      expiresSeconds?: string;
      description: string;
      state: string;
      actorUser?: string;
      reason: string;
      createdAt?: string;
    }) => {
      const forId = parseIntOption(opts.forUser, '--for-user');
      const createdById = opts.createdBy ? parseIntOption(opts.createdBy, '--created-by') : forId;
      const actorId = opts.actorUser ? parseIntOption(opts.actorUser, '--actor-user') : createdById;
      const amountCents = parseIntOption(opts.amount, '--amount');
      const lifetimeMs = opts.expiresSeconds
        ? parseIntOption(opts.expiresSeconds, '--expires-seconds') * 1000
        : parseIntOption(opts.expiresHours, '--expires-hours') * 3_600_000;
      const state = parseState(opts.state);

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const created = await new PaymentRequestService(manager).createPaymentRequest({
          for: await requireUser(forId),
          createdBy: await requireUser(createdById),
          amount: dinero({ amount: amountCents }),
          expiresAt: new Date(Date.now() + lifetimeMs),
          description: opts.description,
        });
        if (opts.createdAt) {
          await setCreatedAt(manager, PaymentRequest, created.id, new Date(opts.createdAt));
        }
        const request = await applyState(manager, created.id, state, actorId, opts.reason);

        return {
          ok: true,
          paymentRequest: PaymentRequestService.asBasePaymentRequestResponse(request),
        };
      });
      emitJson(result);
    });

  program
    .command('transition-payment-request')
    .description('Move an existing PaymentRequest into another state')
    .requiredOption('--id <uuid>', 'PaymentRequest ID')
    .requiredOption('--state <state>', STATES.join('|'))
    .requiredOption('--actor-user <userId>', 'Who cancels or marks paid')
    .option('--reason <text>', 'Reason for paid-marked', 'Scenario bank transfer')
    .action(async (opts: { id: string; state: string; actorUser: string; reason: string }) => {
      const state = parseState(opts.state);
      const actorId = parseIntOption(opts.actorUser, '--actor-user');
      const result = await withBackend(async (connection) => {
        const request = await applyState(connection.manager, opts.id, state, actorId, opts.reason);
        return {
          ok: true,
          paymentRequest: PaymentRequestService.asBasePaymentRequestResponse(request),
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-payment-request')
    .description('Inspect a PaymentRequest, its credit transfers, checkouts, audit entries, beneficiary balance and fines')
    .requiredOption('--id <uuid>', 'PaymentRequest ID')
    .action(async (opts: { id: string }) => {
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const request = await new PaymentRequestService(manager).getPaymentRequest(opts.id);
        if (!request) throw new Error(`Payment request ${opts.id} not found.`);
        const transfers = await manager.find(Transfer, {
          where: { paymentRequest: { id: opts.id } },
          relations: { from: true, to: true },
        });
        const attempts = await manager.find(PaymentRequestAttempt, {
          where: { paymentRequestUuid: opts.id },
          relations: { paymentIntent: true },
          order: { paymentIntent: { id: 'ASC' } },
        });
        const audits = await manager.find(AuditLogEntry, {
          where: { entityType: AuditEntityType.PAYMENT_REQUEST, entityId: opts.id },
          relations: { actor: true },
          order: { id: 'ASC' },
        });
        const [balance] = (await new BalanceService(manager)
          .getBalances({ ids: [request.for.id], includeDeleted: true }))[0];
        return {
          ok: true,
          paymentRequest: PaymentRequestService.asBasePaymentRequestResponse(request),
          transfers: transfers.map((transfer) => ({
            amountCents: transfer.amountInclVat.getAmount(),
            fromId: transfer.from?.id ?? null,
            toId: transfer.to?.id ?? null,
            description: transfer.description,
          })),
          checkouts: attempts.map((attempt) => ({
            stripeId: attempt.paymentIntent.stripeId,
            cancelledWithApi: attempt.paymentIntent.cancelledWithAPI,
          })),
          audits: audits.map((entry) => ({
            action: entry.action,
            actorId: entry.actor?.id ?? null,
            changes: entry.changes,
          })),
          balanceCents: balance?.amount.amount ?? 0,
          fineCents: balance?.fine?.amount ?? 0,
        };
      });
      emitJson(result);
    });
}
