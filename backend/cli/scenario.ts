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

/**
 * Composable Scenario CLI for E2E and agent verification (Stop 8 / Stop 16).
 *
 * Creates and verifies backend states strictly through backend services
 * (UserService, AuthenticationService, TransferService, BalanceService,
 * PaymentRequestService) rather than raw ledger inserts so soft-delete,
 * revisions, RBAC, and cached balances stay consistent.
 *
 * All commands print a single JSON object to stdout for deterministic parsing.
 */

import 'reflect-metadata';
import { program } from 'commander';
import dinero, { Currency } from 'dinero.js';
import log4js from 'log4js';
import Config from '../src/config';
import Database from '../src/database/database';
import initializeDiskStorage from '../src/files/initialize';
import ServerSettingsStore from '../src/server-settings/server-settings-store';
import User, { UserType } from '../src/entity/user/user';
import LocalAuthenticator from '../src/entity/authenticator/local-authenticator';
import PinAuthenticator from '../src/entity/authenticator/pin-authenticator';
import UserService, { AcceptTosResult } from '../src/service/user-service';
import AuthenticationService from '../src/service/authentication-service';
import TransferService from '../src/service/transfer-service';
import BalanceService from '../src/service/balance-service';
import PaymentRequestService from '../src/service/payment-request-service';
import TermsOfServiceService from '../src/service/terms-of-service-service';
import PointOfSaleService from '../src/service/point-of-sale-service';
import QRService from '../src/service/qr-service';
import Balance from '../src/entity/transactions/balance';
import ResetToken from '../src/entity/authenticator/reset-token';
import QRAuthenticator from '../src/entity/authenticator/qr-authenticator';
import StripeDeposit from '../src/entity/stripe/stripe-deposit';
import StripePaymentIntent from '../src/entity/stripe/stripe-payment-intent';
import Transfer from '../src/entity/transactions/transfer';
import DebtorService from '../src/service/debtor-service';
import PointOfSaleRevision from '../src/entity/point-of-sale/point-of-sale-revision';
import RBACService from '../src/service/rbac-service';
import RoleManager from '../src/rbac/role-manager';
import ProductService from '../src/service/product-service';
import TransactionService from '../src/service/transaction-service';
import devSeed from './dev-seed';

function emitJson(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function parseIntOption(value: string, label: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    throw new Error(`${label} must be an integer (received "${value}").`);
  }
  return parsed;
}

async function withBackend<T>(
  fn: (connection: Awaited<ReturnType<typeof Database.initialize>>) => Promise<T>,
  options: { dropSchema?: boolean } = {},
): Promise<T> {
  // Quiet backend info logs so stdout stays valid JSON for callers.
  log4js.configure({
    appenders: { stderr: { type: 'stderr' } },
    categories: { default: { appenders: ['stderr'], level: process.env.SCENARIO_LOG_LEVEL ?? 'error' } },
  });

  const config = Config.get();
  dinero.defaultCurrency = config.currency.code as Currency;
  dinero.defaultPrecision = config.currency.precision;
  initializeDiskStorage();

  const connection = await Database.initialize();
  try {
    if (options.dropSchema) {
      await connection.synchronize(true);
    }
    const store = ServerSettingsStore.getInstance();
    if (!store.initialized) {
      await store.initialize();
    }
    return await fn(connection);
  } finally {
    if (connection.isInitialized) {
      await connection.destroy();
    }
  }
}

async function findUserByEmail(
  manager: Awaited<ReturnType<typeof Database.initialize>>['manager'],
  email: string,
): Promise<User | null> {
  return manager.findOne(User, {
    ...UserService.getOptions({ allowDeleted: false }),
    where: { email, deleted: false },
  });
}

async function getUserBalanceCents(
  manager: Awaited<ReturnType<typeof Database.initialize>>['manager'],
  userId: number,
): Promise<number> {
  const balanceService = new BalanceService(manager);
  const [balances] = await balanceService.getBalances({ ids: [userId], allowDeleted: true });
  return balances[0]?.amount.amount ?? 0;
}

program
  .name('scenario')
  .description('Composable service-layer Scenario CLI for SudoSOS verification');

program
  .command('reset')
  .description('Recreate schema and run the standard dev seed')
  .action(async () => {
    const result = await withBackend(async (connection) => {
      await devSeed();
      const [users, count] = await UserService.getUsers({}, {});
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
  .command('arrange-user')
  .description('Create or update a user through services with an exact starting balance (cents)')
  .requiredOption('--email <email>', 'User email address')
  .option('--first-name <name>', 'First name', 'Scenario')
  .option('--last-name <name>', 'Last name', 'User')
  .option('--type <type>', 'UserType (LOCAL_USER, LOCAL_ADMIN, MEMBER)', 'LOCAL_USER')
  .option('--password <password>', 'Local account password', 'scenario123')
  .option('--pin <pin>', '4-digit POS PIN', '2468')
  .option('--balance <cents>', 'Exact target balance in integer cents (can be negative)')
  .option('--can-go-into-debt', 'Allow user to go into debt', false)
  .option('--skip-tos', 'Leave Terms of Service unaccepted', false)
  .option('--test-login', 'Test DB only: enable synthetic local authentication for access probes')
  .option('--test-grant <resource>', 'Single own activity grant and own-only deposit permission')
  .option('--with-fine', 'Apply a fine before adjusting to the target and mark the inactivity warning')
  .option('--inactive', 'Leave the user inactive (active: false), like an alumnus', false)
  .action(async (opts: {
    email: string;
    firstName: string;
    lastName: string;
    type: string;
    password: string;
    pin: string;
    balance?: string;
    canGoIntoDebt: boolean;
    skipTos: boolean;
    inactive: boolean;
    withFine: boolean;
    testLogin: boolean;
    testGrant?: string;
  }) => {
    if ((opts.testLogin || opts.testGrant || opts.withFine) && !Config.get().app.isTest) {
      throw new Error('Wallet fixtures require NODE_ENV=test');
    }
    const userType = UserType[opts.type as keyof typeof UserType];
    if (!userType) {
      throw new Error(`Invalid --type "${opts.type}".`);
    }

    const result = await withBackend(async (connection) => {
      const { manager } = connection;
      const existing = await findUserByEmail(manager, opts.email);

      let user = existing ?? undefined;
      if (!user) {
        user = await UserService.createUser({
          firstName: opts.firstName,
          lastName: opts.lastName,
          email: opts.email,
          type: userType,
          ofAge: true,
          canGoIntoDebt: opts.canGoIntoDebt,
        });
      }
      if (!user) {
        throw new Error(`Failed to arrange user for email "${opts.email}".`);
      }
      // createUser leaves users inactive; real members are active unless --inactive.
      user = await UserService.updateUser(user.id, { active: !opts.inactive }) ?? user;

      if (opts.testGrant) {
        // INTEGRATION has no default grants. Exercise the real controller policy, not a simulated session.
        if (userType !== UserType.INTEGRATION || !['Transfer', 'Transaction'].includes(opts.testGrant)) {
          throw new Error('Expected an integration fixture and one activity resource');
        }
        const role = await RBACService.createRole({ name: `Only ${opts.testGrant}` });
        await RBACService.addPermissions(role.id, [
          { entity: opts.testGrant, action: 'get', relation: 'own', attributes: ['*'] },
          { entity: 'StripeDeposit', action: 'create', relation: 'own', attributes: ['*'] },
        ]);
        await new RoleManager().setRoleUsers([user], role.name);
      }
      const authService = new AuthenticationService(manager);
      if (opts.testLogin || userType === UserType.LOCAL_USER || userType === UserType.LOCAL_ADMIN) {
        await authService.setUserAuthenticationHash(user, opts.password, LocalAuthenticator);
      }
      if (opts.pin) {
        await authService.setUserAuthenticationHash(user, opts.pin, PinAuthenticator);
      }

      if (!opts.skipTos && user.tosRequired) {
        const currentVersion = await TermsOfServiceService.getCurrentVersion();
        const tosResult = await UserService.acceptToS(user.id, {
          version: currentVersion,
          extensiveDataProcessing: true,
        });
        if (tosResult !== AcceptTosResult.SUCCESS && tosResult !== AcceptTosResult.ALREADY_ACCEPTED) {
          throw new Error(`Failed to accept ToS for user ${user.id}: ${tosResult}`);
        }
      }

      if (opts.withFine) {
        await new TransferService(manager).createTransfer({
          fromId: user.id, toId: undefined, amount: dinero({ amount: 700 }).toObject(), description: 'Scenario debt',
        });
        await new DebtorService(manager).handOutFines({ referenceDate: new Date(), userIds: [user.id] }, user);
      }
      if (opts.balance !== undefined) {
        const targetCents = parseIntOption(opts.balance, '--balance');
        const currentCents = await getUserBalanceCents(manager, user.id);
        const deltaCents = targetCents - currentCents;
        if (deltaCents !== 0) {
          const transferService = new TransferService(manager);
          await transferService.createTransfer({
            fromId: deltaCents < 0 ? user.id : undefined,
            toId: deltaCents > 0 ? user.id : undefined,
            amount: dinero({ amount: Math.abs(deltaCents) }).toObject(),
            description: `Scenario balance adjustment (${targetCents}c)`,
          });
          await new BalanceService(manager).updateBalances({ ids: [user.id] });
        }
      }

      if (opts.withFine) await UserService.updateUser(user.id, { inactiveNotificationSend: true });
      const balanceCents = await getUserBalanceCents(manager, user.id);
      return {
        ok: true,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          type: user.type,
          active: user.active,
        },
        credentials: {
          email: user.email,
          password: opts.password,
          pin: opts.pin,
        },
        balanceCents,
      };
    });
    emitJson(result);
  });

program
  .command('arrange-payment-request')
  .description('Create a PaymentRequest through PaymentRequestService')
  .requiredOption('--for-user <userId>', 'Beneficiary user ID')
  .option('--created-by <userId>', 'Creator user ID (defaults to beneficiary)')
  .requiredOption('--amount <cents>', 'Fixed amount in positive integer cents')
  .option('--expires-hours <hours>', 'Hours until expiry', '24')
  .option('--description <text>', 'Optional description', 'Scenario payment request')
  .action(async (opts: {
    forUser: string;
    createdBy?: string;
    amount: string;
    expiresHours: string;
    description: string;
  }) => {
    const forId = parseIntOption(opts.forUser, '--for-user');
    const createdById = opts.createdBy ? parseIntOption(opts.createdBy, '--created-by') : forId;
    const amountCents = parseIntOption(opts.amount, '--amount');
    const expiresHours = parseIntOption(opts.expiresHours, '--expires-hours');

    const result = await withBackend(async (connection) => {
      const beneficiary = await UserService.getSingleUser(forId);
      const creator = await UserService.getSingleUser(createdById);
      if (!beneficiary) throw new Error(`Beneficiary user ${forId} not found.`);
      if (!creator) throw new Error(`Creator user ${createdById} not found.`);

      const prService = new PaymentRequestService(connection.manager);
      const expiresAt = new Date(Date.now() + expiresHours * 3_600_000);
      const created = await prService.createPaymentRequest({
        for: beneficiary,
        createdBy: creator,
        amount: dinero({ amount: amountCents }),
        expiresAt,
        description: opts.description,
      });

      return {
        ok: true,
        paymentRequest: PaymentRequestService.asBasePaymentRequestResponse(created),
      };
    });
    emitJson(result);
  });

program
  .command('inspect-user')
  .description('Inspect a user and their current balance through services')
  .option('--id <userId>', 'User ID')
  .option('--email <email>', 'User email')
  .action(async (opts: { id?: string; email?: string }) => {
    if (!opts.id && !opts.email) {
      throw new Error('Provide either --id or --email.');
    }

    const result = await withBackend(async (connection) => {
      const { manager } = connection;
      const user = opts.id
        ? await manager.findOneBy(User, { id: parseIntOption(opts.id, '--id') })
        : await findUserByEmail(manager, opts.email ?? '');
      if (!user) {
        throw new Error(`User not found (${opts.id ?? opts.email}).`);
      }

      const balanceCents = await getUserBalanceCents(manager, user.id);
      const cachedRow = await manager.findOne(Balance, { where: { userId: user.id } });
      return {
        ok: true,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          type: user.type,
          active: user.active,
          deleted: user.deleted,
          extensiveDataProcessing: user.extensiveDataProcessing,
          lastSeen: user.lastSeen ? user.lastSeen.toISOString() : null,
          tosStatus: await TermsOfServiceService.getUserTosStatus(user),
        },
        balanceCents,
        cachedBalanceCents: cachedRow ? cachedRow.amount.getAmount() : null,
      };
    });
    emitJson(result);
  });

program
  .command('update-user')
  .description('Change a user\'s name through UserService, as an admin edit would')
  .requiredOption('--email <email>', 'User email')
  .option('--first-name <firstName>', 'New first name')
  .option('--last-name <lastName>', 'New last name')
  .action(async (opts: { email: string; firstName?: string; lastName?: string }) => {
    const result = await withBackend(async (connection) => {
      const user = await findUserByEmail(connection.manager, opts.email);
      if (!user) throw new Error(`User not found (${opts.email}).`);
      const updated = await UserService.updateUser(user.id, {
        ...(opts.firstName !== undefined ? { firstName: opts.firstName } : {}),
        ...(opts.lastName !== undefined ? { lastName: opts.lastName } : {}),
      });
      return { ok: true, user: { id: user.id, firstName: updated?.firstName, lastName: updated?.lastName } };
    });
    emitJson(result);
  });

program
  .command('delete-user')
  .description('Soft-delete a user through UserService. Their tokens stop working at once.')
  .requiredOption('--email <email>', 'User email')
  .action(async (opts: { email: string }) => {
    const result = await withBackend(async (connection) => {
      const user = await findUserByEmail(connection.manager, opts.email);
      if (!user) throw new Error(`User not found (${opts.email}).`);
      const closed = await UserService.closeUser(user.id, true);
      return { ok: true, user: { id: user.id, deleted: closed?.deleted ?? false } };
    });
    emitJson(result);
  });

program
  .command('arrange-reset-token')
  .description('Issue a password reset token through AuthenticationService and print it')
  .requiredOption('--email <email>', 'Email of the local user')
  .option('--expired', 'Make the token expire in the past', false)
  .action(async (opts: { email: string; expired: boolean }) => {
    const result = await withBackend(async (connection) => {
      const { manager } = connection;
      const user = await findUserByEmail(manager, opts.email);
      if (!user) throw new Error(`User not found (${opts.email}).`);
      const { resetToken, password } = await new AuthenticationService(manager).createResetToken(user);
      if (opts.expired) {
        resetToken.expires = new Date(Date.now() - 60_000);
        await manager.save(resetToken);
      }
      return {
        ok: true,
        accountMail: user.email,
        token: password,
        expires: resetToken.expires.toISOString(),
      };
    });
    emitJson(result);
  });

program
  .command('inspect-reset-token')
  .description('Show the stored reset token row of a user (hash and expiry), if any')
  .requiredOption('--email <email>', 'User email')
  .action(async (opts: { email: string }) => {
    const result = await withBackend(async (connection) => {
      const { manager } = connection;
      const user = await findUserByEmail(manager, opts.email);
      const row = user
        ? await manager.findOne(ResetToken, { where: { user: { id: user.id } } })
        : null;
      return {
        ok: true,
        userExists: user !== null,
        resetToken: row ? { hash: row.hash, expires: row.expires.toISOString() } : null,
      };
    });
    emitJson(result);
  });

program
  .command('set-maintenance')
  .description('Turn maintenance mode on or off through ServerSettingsStore')
  .option('--on', 'Enable maintenance mode')
  .option('--off', 'Disable maintenance mode')
  .action(async (opts: { on?: boolean; off?: boolean }) => {
    if (opts.on === opts.off) throw new Error('Pass exactly one of --on or --off.');
    const result = await withBackend(async () => {
      await ServerSettingsStore.getInstance().setSetting('maintenanceMode', opts.on === true);
      return { ok: true, maintenanceMode: opts.on === true };
    });
    emitJson(result);
  });

program
  .command('arrange-qr-session')
  .description('Create a point of sale and a QR sign-in session bound to it through QRService')
  .option('--name <name>', 'Name of the point of sale', 'Scenario Till')
  .option('--cancelled', 'Cancel the session after creating it', false)
  .action(async (opts: { name: string; cancelled: boolean }) => {
    const result = await withBackend(async (connection) => {
      const { manager } = connection;
      const owner = await manager.findOne(User, {
        ...UserService.getOptions({ allowDeleted: false }),
        where: { type: UserType.ORGAN, deleted: false },
      });
      if (!owner) throw new Error('No organ found to own the point of sale; run reset first.');
      const revision = await PointOfSaleService.createPointOfSale({
        ownerId: owner.id,
        name: opts.name,
        containers: [],
        useAuthentication: true,
      });
      if (!revision) throw new Error('Failed to create the point of sale.');

      const qrService = new QRService(manager);
      const qr = await qrService.create(revision.pointOfSale);
      if (opts.cancelled) await qrService.cancel(qr);
      return {
        ok: true,
        sessionId: qr.sessionId,
        pointOfSale: { id: revision.pointOfSale.id, name: revision.name },
      };
    });
    emitJson(result);
  });

program
  .command('inspect-qr-session')
  .description('Show the status and confirming user of a QR sign-in session')
  .requiredOption('--session-id <id>', 'QR session ID')
  .action(async (opts: { sessionId: string }) => {
    const result = await withBackend(async (connection) => {
      const qr = await connection.manager.findOne(QRAuthenticator, {
        where: { sessionId: opts.sessionId },
        relations: { user: true },
      });
      if (!qr) throw new Error(`QR session not found (${opts.sessionId}).`);
      return { ok: true, status: qr.status, userId: qr.user?.id ?? null };
    });
    emitJson(result);
  });

program
  .command('wallet-activity')
  .requiredOption('--id <id>')
  .option('--unrelated', 'Post an unrelated 2000-cent transfer without changing the cache')
  .option('--purchase', 'Buy one seeded item for 125 cents after the five credits')
  .action(async (opts: { id: string; purchase?: boolean; unrelated?: boolean }) => {
    const id = parseIntOption(opts.id, '--id');
    emitJson(await withBackend(async ({ manager }) => {
      if (!Config.get().app.isTest) throw new Error('Wallet activity requires NODE_ENV=test');
      const transfers = new TransferService(manager);
      if (opts.unrelated) {
        await transfers.createTransfer({
          fromId: undefined, toId: id, amount: dinero({ amount: 2000 }).toObject(), description: 'Unrelated credit',
        });
        return { ok: true };
      }
      for (let i = 0; i < 5; i++) {
        await transfers.createTransfer({
          fromId: undefined, toId: id, amount: dinero({ amount: 100 }).toObject(),
          createdAt: opts.purchase ? new Date(Date.now() - (6 - i) * 1000).toISOString() : undefined,
          description: `Credit ${i}`,
        });
      }
      if (!opts.purchase) return { ok: true };
      const loadTill = () => manager.find(PointOfSaleRevision, {
        relations: { pointOfSale: true, containers: { container: { owner: true }, products: { product: true, vat: true, category: true } } },
        order: { revision: 'DESC' },
      });
      const original = (await loadTill())[0].containers[0].products[0];
      const product = await ProductService.updateProduct({
        id: original.product.id, vat: original.vat.id, category: original.category.id,
        name: 'Scenario item', alcoholPercentage: 0, priceInclVat: dinero({ amount: 125 }).toObject(),
      });
      const [pos] = await loadTill();
      const container = pos.containers.find((c) => c.products.some((p) => p.product.id === original.product.id));
      const totalPriceInclVat = product.priceInclVat.toObject();
      const to = container.container.owner.id;
      const req = {
        from: id, createdBy: id, totalPriceInclVat,
        pointOfSale: { id: pos.pointOfSale.id, revision: pos.revision },
        subTransactions: [{
          to, totalPriceInclVat, container: { id: container.container.id, revision: container.revision },
          subTransactionRows: [{ product: { id: product.product.id, revision: product.revision }, amount: 1, totalPriceInclVat }],
        }],
      };
      const transactions = new TransactionService(manager);
      const { valid, context } = await transactions.verifyTransaction(req);
      if (!valid || !context) throw new Error('Invalid scenario purchase');
      const transaction = await transactions.createTransaction(req, context);
      const seller = await manager.findOneByOrFail(User, { id: to });
      const page = await UserService.getUserFinancialMutations(seller, {}, { take: 5, skip: 0 });
      const sale = page.records.find((row) => row.type === 'transaction' && row.mutation.id === transaction.id);
      if (!sale || !('value' in sale.mutation)) throw new Error('Missing seller transaction');
      return { seller: to, subtotal: sale.mutation.value.amount };
    }));
  });

program
  .command('verify-balances')
  .description('Assert cached balance rows match full recomputation from transactions and transfers')
  .option('--user-id <userId>', 'Optional single user ID to verify')
  .option('--wallet', 'Check live balances before refreshing and inspecting wallet settlement')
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
      const [serviceBalances] = ids.length > 0
        ? await balanceService.getBalances({ ids, allowDeleted: true })
        : [[], 0];
      const serviceMap = new Map(serviceBalances.map((b) => [b.id, b.amount.amount]));

      if (opts.wallet) {
        if (!targetUserId || !Config.get().app.isTest) throw new Error('Expected a test wallet and --user-id');
        for (const row of recomputedRows) {
          if (serviceMap.get(row.userId) !== row.recomputedCents) throw new Error(`Live balance drift for ${row.userId}`);
        }
        await balanceService.updateBalances({ ids });
      }
      const cachedRows = targetUserId !== undefined
        ? await manager.find(Balance, { where: { userId: targetUserId } })
        : await manager.find(Balance);
      const cachedMap = new Map(cachedRows.map((row) => [row.userId, row.amount.getAmount()]));

      const drifts: Array<{
        userId: number;
        recomputedCents: number;
        serviceCents: number | null;
        cachedCents: number | null;
      }> = [];

      for (const row of recomputedRows) {
        const userId = Number(row.userId);
        const recomputedCents = Number(row.recomputedCents);
        const serviceCents = serviceMap.has(userId) ? (serviceMap.get(userId) ?? null) : null;
        const cachedCents = cachedMap.has(userId) ? (cachedMap.get(userId) ?? null) : null;

        const serviceDrift = serviceCents !== null && serviceCents !== recomputedCents;
        const cacheDrift = cachedCents !== null && cachedCents !== recomputedCents;
        if (serviceDrift || cacheDrift) {
          drifts.push({
            userId,
            recomputedCents,
            serviceCents,
            cachedCents,
          });
        }
      }

      if (opts.wallet && targetUserId) {
        const user = await manager.findOneOrFail(User, { where: { id: targetUserId }, relations: { currentFines: true } });
        const deposits = await manager.find(StripeDeposit, {
          where: { to: { id: user.id } }, relations: { transfer: true, stripePaymentIntent: { paymentIntentStatuses: true } }, order: { id: 'ASC' },
        });
        const credits = await manager.find(Transfer, { where: { to: { id: user.id } }, relations: { from: true } });
        return {
          ok: drifts.length === 0, drifts, balance: serviceMap.get(user.id), cached: cachedMap.get(user.id),
          active: user.active, warned: user.inactiveNotificationSend, fined: !!user.currentFines,
          intents: (await manager.find(StripePaymentIntent)).filter((pi) => pi.stripeId.startsWith('pi_verify_')).length, credits: credits.length,
          deposits: deposits.map(({ id, stripePaymentIntent: intent, transfer }) => ({
            id, stripeId: intent.stripeId, states: intent.paymentIntentStatuses.map((s) => s.state).sort(),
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

program.parseAsync(process.argv).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`scenario error: ${message}\n`);
  process.exit(1);
});
