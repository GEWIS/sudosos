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
import Config from '../../src/config';
import type { TransactionRequest } from '../../src/controller/request/transaction-request';
import AuditLogEntry, { AuditEntityType } from '../../src/entity/audit/audit-log-entry';
import PointOfSale from '../../src/entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../../src/entity/point-of-sale/point-of-sale-revision';
import Role from '../../src/entity/rbac/role';
import { StripePaymentIntentState } from '../../src/entity/stripe/stripe-payment-intent-status';
import User, { UserType } from '../../src/entity/user/user';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import StripeWebhookService from '../../src/service/stripe-webhook-service';
import TerminalPaymentService from '../../src/service/terminal-payment-service';
import TransactionService from '../../src/service/transaction-service';
import { emitJson, findUserByEmail, parseIntOption, withBackend } from './core';
import { READER_ID, stubStripeHardwareAndIntents } from './wallet-activity';

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Backoffice points of sale fixtures require NODE_ENV=test');
  }
}

function collectList(value: string, previous: string[]): string[] {
  return [...previous, value];
}

async function currentRevision(manager: EntityManager, posId: number): Promise<PointOfSaleRevision> {
  const pos = await manager.findOneOrFail(PointOfSale, { where: { id: posId }, withDeleted: true });
  return manager.findOneOrFail(PointOfSaleRevision, {
    where: { pointOfSaleId: posId, revision: pos.currentRevision },
    relations: {
      pointOfSale: { user: true },
      containers: { container: { owner: true }, products: { product: true } },
    },
    withDeleted: true,
  });
}

/** One of every product on the point of sale. */
function oneOfEverything(pos: PointOfSaleRevision, from: number, createdBy: number): TransactionRequest {
  const subTransactions = pos.containers.map((container) => ({
    to: container.container.owner.id,
    container: { id: container.container.id, revision: container.revision },
    totalPriceInclVat: container.products
      .reduce((sum, product) => sum.add(product.priceInclVat), dinero({ amount: 0 })).toObject(),
    subTransactionRows: container.products.map((product) => ({
      product: { id: product.product.id, revision: product.revision },
      amount: 1,
      totalPriceInclVat: product.priceInclVat.toObject(),
    })),
  }));
  return {
    from,
    createdBy,
    pointOfSale: { id: pos.pointOfSale.id, revision: pos.revision },
    subTransactions,
    totalPriceInclVat: subTransactions
      .reduce((sum, sub) => sum.add(dinero(sub.totalPriceInclVat)), dinero({ amount: 0 })).toObject(),
  };
}

/** `backoffice/points-of-sale`: tills, purchases on a till, and their database state. */
export function register(program: Command): void {
  program
    .command('arrange-pos')
    .description('Create a point of sale via PointOfSaleService')
    .requiredOption('--name <name>', 'Point of sale name')
    .requiredOption('--organ-name <name>', 'Owning organ name')
    .option('--use-authentication', 'Self-service: buyers sign in themselves', false)
    .option('--container-id <id>', 'Repeatable container ID to attach', collectList, [])
    .option('--cashier-role-name <name>', 'Repeatable custom role that may ring up sales', collectList, [])
    .action(async (opts: {
      name: string;
      organName: string;
      useAuthentication: boolean;
      containerId: string[];
      cashierRoleName: string[];
    }) => {
      requireTest();
      const containers = opts.containerId.map((value) => parseIntOption(value, '--container-id'));
      emitJson(await withBackend(async ({ manager }) => {
        const owner = await manager.findOneOrFail(User, {
          where: { firstName: opts.organName, type: UserType.ORGAN, deleted: false },
        });
        const cashierRoleIds = await Promise.all(opts.cashierRoleName.map(async (name) => (
          (await manager.findOneOrFail(Role, { where: { name } })).id
        )));
        const created = await new PointOfSaleService(manager).createPointOfSale({
          ownerId: owner.id,
          name: opts.name,
          useAuthentication: opts.useAuthentication,
          containers,
          cashierRoleIds,
        }, owner);
        if (!created) throw new Error(`Could not create point of sale "${opts.name}".`);
        return { ok: true, pos: { id: created.pointOfSaleId, name: created.name, ownerId: owner.id } };
      }));
    });

  program
    .command('arrange-pos-purchase')
    .description('Buy one of every product on a point of sale')
    .requiredOption('--pos-id <id>', 'Point of sale ID')
    .option('--buyer-email <email>', 'Buyer of a normal purchase')
    .option('--card', 'Anonymous guest who pays on the card terminal', false)
    .action(async (opts: { posId: string; buyerEmail?: string; card: boolean }) => {
      requireTest();
      if (opts.card === Boolean(opts.buyerEmail)) {
        throw new Error('Pass either --buyer-email or --card.');
      }
      emitJson(await withBackend(async ({ manager }) => {
        const pos = await currentRevision(manager, parseIntOption(opts.posId, '--pos-id'));
        const buyer = opts.buyerEmail
          ? await findUserByEmail(manager, opts.buyerEmail)
          : pos.pointOfSale.user;
        if (!buyer) throw new Error(`Buyer "${opts.buyerEmail}" not found.`);
        const request = oneOfEverything(pos, buyer.id, buyer.id);
        const transactions = new TransactionService(manager);
        const { valid, context } = await transactions.verifyTransaction(
          request, false, undefined, undefined, { skipPosAuthorization: true, allowPointOfSaleBuyer: opts.card },
        );
        if (!valid || !context) throw new Error('Invalid scenario purchase');

        const cents = request.totalPriceInclVat.amount;
        if (!opts.card) {
          const transaction = await transactions.createTransaction(request, context);
          return { ok: true, transactionId: transaction.id, cents };
        }

        stubStripeHardwareAndIntents();
        const payments = new TerminalPaymentService(manager);
        const payment = await payments.createTerminalPayment({ transaction: request }, context, buyer);
        await payments.startTerminalPayment(payment.id, { stripeTerminalId: READER_ID }, buyer);
        await new StripeWebhookService(manager)
          .createNewPaymentIntentStatus(payment.stripePaymentIntent.id, StripePaymentIntentState.SUCCEEDED);
        const paid = await payments.getTerminalPayment(payment.id);
        if (!paid?.finalTransaction) throw new Error('The card payment did not settle');
        return { ok: true, transactionId: paid.finalTransaction.id, cents };
      }));
    });

  program
    .command('inspect-pos')
    .description('Inspect a point of sale, its user, its settings and its audit trail')
    .requiredOption('--pos-id <id>', 'Point of sale ID')
    .action(async (opts: { posId: string }) => {
      requireTest();
      const posId = parseIntOption(opts.posId, '--pos-id');
      emitJson(await withBackend(async ({ manager }) => {
        const pos = await manager.findOneOrFail(PointOfSale, {
          where: { id: posId },
          relations: { owner: true, user: true, cashierRoles: true },
          withDeleted: true,
        });
        const revision = await currentRevision(manager, posId);
        const audits = await manager.find(AuditLogEntry, {
          where: { entityType: AuditEntityType.POINT_OF_SALE, entityId: String(posId) },
          order: { id: 'ASC' },
        });
        return {
          ok: true,
          pos: {
            id: pos.id,
            name: revision.name,
            useAuthentication: revision.useAuthentication,
            themeOverride: pos.themeOverride,
            currentRevision: pos.currentRevision,
            deletedAt: pos.deletedAt?.toISOString() ?? null,
            ownerId: pos.owner.id,
            user: { id: pos.user.id, type: pos.user.type, active: pos.user.active, deleted: pos.user.deleted },
            containerIds: revision.containers.map((c) => c.container.id).sort((a, b) => a - b),
            cashierRoles: pos.cashierRoles.map((role) => role.name).sort(),
            auditActions: audits.map((entry) => entry.action),
          },
        };
      }));
    });
}
