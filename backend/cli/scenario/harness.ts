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
import User from '../../src/entity/user/user';
import UserService from '../../src/service/user-service';
import BalanceService from '../../src/service/balance-service';
import StripeDeposit from '../../src/entity/stripe/stripe-deposit';
import StripePaymentIntent from '../../src/entity/stripe/stripe-payment-intent';
import Transfer from '../../src/entity/transactions/transfer';
import devSeed from '../dev-seed';
import { emitJson, parseIntOption, withBackend } from './core';

/** Database reset and ledger invariants shared by every slice. */
export function register(program: Command): void {
  program
    .command('reset')
    .description('Recreate schema and run the standard dev seed')
    .action(async () => {
      const result = await withBackend(async (connection) => {
        await devSeed();
        const [users, count] = await new UserService().getUsers({}, {});
        const balanceService = new BalanceService(connection.manager);
        await balanceService.updateBalances({});
        return {
          ok: true,
          seededUsers: count,
          users: users.map((u) => ({ id: u.id, email: u.email, type: u.type })),
        };
      }, { dropSchema: true });
      emitJson(result);
    });

  program
    .command('verify-balances')
    .description('Assert service balances match full recomputation from transactions and transfers')
    .option('--user-id <userId>', 'Optional single user ID to verify')
    .option('--wallet', 'Check balances before and after refreshing the balance periods, and inspect wallet settlement')
    .action(async (opts: { userId?: string; wallet?: boolean }) => {
      const targetUserId = opts.userId ? parseIntOption(opts.userId, '--user-id') : undefined;

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const whereClause = targetUserId !== undefined ? 'WHERE u.id = ?' : '';
        const params = targetUserId !== undefined ? [targetUserId] : [];

        const recomputedRows = await manager.query(
          `SELECT u.id AS userId, COALESCE(SUM(m.delta), 0) AS recomputedCents
           FROM "user" u
           LEFT JOIN (
             SELECT t.fromId AS uid, (str.amount * pr.priceInclVat * -1) AS delta
             FROM "transaction" t
             INNER JOIN sub_transaction st ON st.transactionId = t.id
             INNER JOIN sub_transaction_row str ON str.subTransactionId = st.id
             INNER JOIN product_revision pr ON pr.productId = str.productProductId AND pr.revision = str.productRevision
             UNION ALL
             SELECT st.toId AS uid, (str.amount * pr.priceInclVat) AS delta
             FROM sub_transaction st
             INNER JOIN "transaction" t ON t.id = st.transactionId
             INNER JOIN sub_transaction_row str ON str.subTransactionId = st.id
             INNER JOIN product_revision pr ON pr.productId = str.productProductId AND pr.revision = str.productRevision
             UNION ALL
             SELECT tr.fromId AS uid, (tr.amountInclVat * -1) AS delta
             FROM transfer tr WHERE tr.fromId IS NOT NULL
             UNION ALL
             SELECT tr.toId AS uid, tr.amountInclVat AS delta
             FROM transfer tr WHERE tr.toId IS NOT NULL
           ) m ON m.uid = u.id
           ${whereClause}
           GROUP BY u.id`,
          params,
        ) as Array<{ userId: number; recomputedCents: number }>;

        const balanceService = new BalanceService(manager);
        const ids = recomputedRows.map((row) => Number(row.userId));
        const readBalances = async () => {
          const [balances] = await balanceService.getBalances({ ids, includeDeleted: true });
          return new Map(balances.map((b) => [b.id, b.amount.amount]));
        };
        let serviceMap = await readBalances();

        if (opts.wallet) {
          if (!targetUserId || !Config.get().app.isTest) throw new Error('Expected a test wallet and --user-id');
          for (const row of recomputedRows) {
            if (serviceMap.get(row.userId) !== row.recomputedCents) throw new Error(`Live balance drift for ${row.userId}`);
          }
          await balanceService.updateBalances({ ids });
          serviceMap = await readBalances();
        }

        const drifts: Array<{
          userId: number;
          recomputedCents: number;
          serviceCents: number;
        }> = [];

        for (const row of recomputedRows) {
          const userId = Number(row.userId);
          const recomputedCents = Number(row.recomputedCents);
          const serviceCents = serviceMap.get(userId);
          if (serviceCents !== undefined && serviceCents !== recomputedCents) {
            drifts.push({ userId, recomputedCents, serviceCents });
          }
        }

        if (opts.wallet && targetUserId) {
          const user = await manager.findOneOrFail(User, { where: { id: targetUserId }, relations: { currentFines: true } });
          const deposits = await manager.find(StripeDeposit, {
            where: { to: { id: user.id } }, relations: { transfer: true, stripePaymentIntent: { paymentIntentStatuses: true } }, order: { id: 'ASC' },
          });
          const credits = await manager.find(Transfer, { where: { to: { id: user.id } }, relations: { from: true } });
          const warned = user.inactiveNotificationSentAt !== null
            && !credits.some((tr) => tr.createdAt > user.inactiveNotificationSentAt!);
          return {
            ok: drifts.length === 0, drifts, balance: serviceMap.get(user.id),
            active: user.active, warned, fined: !!user.currentFines,
            intents: (await manager.find(StripePaymentIntent)).filter((pi) => pi.stripeId.startsWith('pi_verify_')).length, credits: credits.length,
            deposits: deposits.map(({ id, stripePaymentIntent: intent, transfer }) => ({
              id, stripeId: intent.stripeId, cancelledWithApi: intent.cancelledWithAPI, states: intent.paymentIntentStatuses.map((s) => s.state).sort(),
              amount: intent.amount.getAmount(), transfer: transfer?.id ?? null,
              matching: credits.filter((tr) => !tr.from && tr.description === intent.stripeId
                && tr.amountInclVat.getAmount() === intent.amount.getAmount()).map((tr) => tr.id),
            })),
          };
        }
        return {
          ok: drifts.length === 0,
          checkedUsers: recomputedRows.length,
          drifts,
        };
      });

      emitJson(result);
      if (!result.ok) {
        process.exitCode = 1;
      }
    });
}
