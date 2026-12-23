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
import User, { UserType } from '../../src/entity/user/user';
import VatGroup from '../../src/entity/vat-group';
import ProductCategory from '../../src/entity/product/product-category';
import type { TransactionRequest } from '../../src/controller/request/transaction-request';
import UserService, { AcceptTosResult } from '../../src/service/user-service';
import TermsOfServiceService from '../../src/service/terms-of-service-service';
import TransferService from '../../src/service/transfer-service';
import BalanceService from '../../src/service/balance-service';
import DebtorService from '../../src/service/debtor-service';
import ProductService from '../../src/service/product-service';
import ContainerService from '../../src/service/container-service';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import TransactionService from '../../src/service/transaction-service';
import {
  emitJson,
  findScenarioActor,
  findUserByEmail,
  getUserBalanceCents,
  parseIntOption,
  withBackend,
} from './core';

const HOUR_MS = 60 * 60 * 1000;
const VALID_FINE_CENTS = new Set([100, 200, 300, 400, 500]);

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Backoffice users fixtures require NODE_ENV=test');
  }
}

async function requireUser(manager: EntityManager, email: string): Promise<User> {
  const user = await findUserByEmail(manager, email);
  if (!user) throw new Error(`User not found (${email}).`);
  return user;
}

function organSlug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return (cleaned || 'organ').slice(0, 50);
}

async function findOrCreateOrgan(manager: EntityManager, organName: string): Promise<User> {
  let organ = await manager.findOne(User, {
    where: { firstName: organName, type: UserType.ORGAN, deleted: false },
  });
  if (!organ) {
    const actor = await findScenarioActor(manager);
    const created = await new UserService().createUser({
      firstName: organName,
      lastName: '',
      email: `${organSlug(organName)}@organ.test`,
      type: UserType.ORGAN,
      ofAge: true,
      canGoIntoDebt: false,
    }, actor);
    if (!created) {
      throw new Error(`Failed to create organ "${organName}".`);
    }
    organ = (await new UserService().updateUser(created.id, { active: true }, actor)) ?? created;
  } else if (!organ.active) {
    const actor = await findScenarioActor(manager);
    organ = (await new UserService().updateUser(organ.id, { active: true }, actor)) ?? organ;
  }
  return organ;
}

/** `backoffice/users`: debtor fine and shared-till organ sale fixtures. */
export function register(program: Command): void {
  program
    .command('arrange-user-fine')
    .description(
      'Arrange a debtor with a real FineHandoutEvent, UserFineGroup, Fine, and optional partial waiver via DebtorService',
    )
    .requiredOption('--email <email>', 'Debtor user email')
    .requiredOption('--debt-cents <cents>', 'Positive integer debt in cents before the fine is handed out')
    .requiredOption('--fine-cents <cents>', 'Fine amount in cents (100, 200, 300, 400, or 500)')
    .option('--waived-cents <cents>', 'Optional waived amount in cents (1 <= waived <= fine)')
    .action(async (opts: {
      email: string;
      debtCents: string;
      fineCents: string;
      waivedCents?: string;
    }) => {
      requireTest();
      const debtCents = parseIntOption(opts.debtCents, '--debt-cents');
      if (debtCents <= 0) {
        throw new Error(`--debt-cents must be a positive integer (received ${debtCents}).`);
      }
      const fineCents = parseIntOption(opts.fineCents, '--fine-cents');
      if (!VALID_FINE_CENTS.has(fineCents)) {
        throw new Error(
          `--fine-cents must be one of 100, 200, 300, 400, 500 (received ${fineCents}).`,
        );
      }
      const waivedCents = opts.waivedCents !== undefined
        ? parseIntOption(opts.waivedCents, '--waived-cents')
        : undefined;
      if (waivedCents !== undefined && (waivedCents <= 0 || waivedCents > fineCents)) {
        throw new Error(
          `--waived-cents must be between 1 and ${fineCents} (received ${waivedCents}).`,
        );
      }

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await requireUser(manager, opts.email);
        const transferService = new TransferService(manager);
        const balanceService = new BalanceService(manager);

        const now = Date.now();
        const debtAt = new Date(now - 2 * 60_000);
        const referenceDate = new Date(now);

        await balanceService.clearBalanceCache([user.id]);

        const [refBalances] = await balanceService.getBalances({
          date: referenceDate,
          ids: [user.id],
          includeDeleted: true,
        });
        const refBalanceCents = refBalances[0]?.amount.amount ?? 0;
        const requiredRefCents = -(fineCents * 5);
        const refDeltaCents = requiredRefCents - refBalanceCents;
        if (refDeltaCents !== 0) {
          await transferService.createTransfer({
            fromId: refDeltaCents < 0 ? user.id : undefined,
            toId: refDeltaCents > 0 ? user.id : undefined,
            amount: dinero({ amount: Math.abs(refDeltaCents) }).toObject(),
            description: 'Scenario initial debt',
            createdAt: debtAt.toISOString(),
          });
        }

        await balanceService.clearBalanceCache([user.id]);

        const admin = (await findUserByEmail(manager, 'admin@sudosos.nl'))
          ?? (await manager.findOne(User, {
            ...UserService.getOptions({ allowDeleted: false }),
            where: { type: UserType.LOCAL_ADMIN, deleted: false, active: true },
          }))
          ?? user;

        const debtorService = new DebtorService(manager);
        const handoutEvent = await debtorService.handOutFines(
          { referenceDate: new Date(), userIds: [user.id] },
          admin,
        );
        const [handedFine] = handoutEvent.fines;
        if (!handedFine || handedFine.amount.getAmount() !== fineCents) {
          throw new Error(
            `Expected fine of ${fineCents} cents, got ${handedFine ? handedFine.amount.getAmount() : 0}.`,
          );
        }

        const postFineCents = await getUserBalanceCents(manager, user.id);
        const targetPostFineCents = -(debtCents + fineCents);
        const adjustDeltaCents = targetPostFineCents - postFineCents;
        if (adjustDeltaCents !== 0) {
          await transferService.createTransfer({
            fromId: adjustDeltaCents < 0 ? user.id : undefined,
            toId: adjustDeltaCents > 0 ? user.id : undefined,
            amount: dinero({ amount: Math.abs(adjustDeltaCents) }).toObject(),
            description: adjustDeltaCents > 0 ? 'Scenario partial repayment' : 'Scenario additional debt',
          });
        }

        if (waivedCents !== undefined) {
          await debtorService.waiveFines(user.id, {
            amount: dinero({ amount: waivedCents }).toObject(),
          }, admin);
        }

        await balanceService.clearBalanceCache([user.id]);
        const finalBalance = await balanceService.getBalance(user.id);
        if (!finalBalance) {
          throw new Error(`Balance not found for user ${user.id}.`);
        }

        return {
          ok: true,
          userId: user.id,
          balanceCents: finalBalance.amount.amount,
          fineCents: finalBalance.fine?.amount ?? 0,
          waivedCents: finalBalance.fineWaived?.amount ?? 0,
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-shared-organ-sale')
    .description(
      'Create a real Transaction where a buyer buys a seller organ product from a container hosted on another organ POS',
    )
    .requiredOption('--buyer-email <email>', 'Buyer user email')
    .requiredOption('--seller-organ-name <name>', 'Seller organ firstName (owns product and container)')
    .requiredOption('--pos-organ-name <name>', 'POS owner organ firstName (owns point of sale)')
    .requiredOption('--price-cents <cents>', 'Product price in positive integer cents')
    .option('--product-name <name>', 'Product name', 'Committee Snack')
    .option('--buyer-credit-cents <cents>', 'Optional credit transfer in positive integer cents to add to buyer first')
    .action(async (opts: {
      buyerEmail: string;
      sellerOrganName: string;
      posOrganName: string;
      priceCents: string;
      productName: string;
      buyerCreditCents?: string;
    }) => {
      requireTest();
      const priceCents = parseIntOption(opts.priceCents, '--price-cents');
      if (priceCents <= 0) {
        throw new Error(`--price-cents must be a positive integer (received ${priceCents}).`);
      }
      const buyerCreditCents = opts.buyerCreditCents !== undefined
        ? parseIntOption(opts.buyerCreditCents, '--buyer-credit-cents')
        : undefined;
      if (buyerCreditCents !== undefined && buyerCreditCents <= 0) {
        throw new Error(
          `--buyer-credit-cents must be a positive integer (received ${buyerCreditCents}).`,
        );
      }

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        let buyer = await requireUser(manager, opts.buyerEmail);
        if (buyer.type === UserType.ORGAN) {
          throw new Error(`Buyer "${opts.buyerEmail}" cannot be an ORGAN account.`);
        }
        const actor = await findScenarioActor(manager);
        if (!buyer.active) {
          buyer = (await new UserService().updateUser(buyer.id, { active: true }, actor)) ?? buyer;
        }
        if (buyer.tosRequired) {
          const accepted = await new TermsOfServiceService(manager).haveUsersAcceptedCurrent([buyer]);
          if (!accepted) {
            const version = await TermsOfServiceService.getCurrentVersion();
            const tosResult = await new UserService().acceptToS(buyer.id, {
              version,
              extensiveDataProcessing: true,
            });
            if (tosResult !== AcceptTosResult.SUCCESS && tosResult !== AcceptTosResult.ALREADY_ACCEPTED) {
              throw new Error(`Failed to accept ToS for buyer ${buyer.id}: ${tosResult}`);
            }
          }
        }

        if (buyerCreditCents !== undefined) {
          await new TransferService(manager).createTransfer({
            fromId: undefined,
            toId: buyer.id,
            amount: dinero({ amount: buyerCreditCents }).toObject(),
            description: 'Scenario credit',
          });
        } else {
          const buyerBalanceCents = await getUserBalanceCents(manager, buyer.id);
          if (buyerBalanceCents < priceCents && !buyer.canGoIntoDebt) {
            buyer = (await new UserService().updateUser(buyer.id, { canGoIntoDebt: true }, actor)) ?? buyer;
          }
        }

        const sellerOrgan = await findOrCreateOrgan(manager, opts.sellerOrganName);
        const posOrgan = await findOrCreateOrgan(manager, opts.posOrganName);

        const [vatGroup] = await manager.find(VatGroup, { take: 1 });
        if (!vatGroup) {
          throw new Error('No VatGroup found; run reset first.');
        }
        const [category] = await manager.find(ProductCategory, { take: 1 });
        if (!category) {
          throw new Error('No ProductCategory found; run reset first.');
        }

        const priceObj = dinero({ amount: priceCents }).toObject();
        const productRevision = await new ProductService().createProduct({
          ownerId: sellerOrgan.id,
          name: opts.productName,
          priceInclVat: priceObj,
          vat: vatGroup.id,
          category: category.id,
          alcoholPercentage: 0,
        }, sellerOrgan);
        if (!productRevision) {
          throw new Error(`Failed to create product "${opts.productName}".`);
        }

        const containerRevision = await new ContainerService().createContainer({
          ownerId: sellerOrgan.id,
          name: `${sellerOrgan.firstName} Shelf`,
          public: true,
          products: [productRevision.productId],
        }, sellerOrgan);
        if (!containerRevision) {
          throw new Error(`Failed to create container for "${sellerOrgan.firstName}".`);
        }

        const posRevision = await new PointOfSaleService().createPointOfSale({
          ownerId: posOrgan.id,
          name: `${posOrgan.firstName} Shared Till`,
          containers: [containerRevision.containerId],
          useAuthentication: false,
        }, posOrgan);
        if (!posRevision) {
          throw new Error(`Failed to create point of sale for "${posOrgan.firstName}".`);
        }

        const req: TransactionRequest = {
          from: buyer.id,
          createdBy: buyer.id,
          totalPriceInclVat: priceObj,
          pointOfSale: {
            id: posRevision.pointOfSaleId,
            revision: posRevision.revision,
          },
          subTransactions: [
            {
              to: sellerOrgan.id,
              container: {
                id: containerRevision.containerId,
                revision: containerRevision.revision,
              },
              totalPriceInclVat: priceObj,
              subTransactionRows: [
                {
                  product: {
                    id: productRevision.productId,
                    revision: productRevision.revision,
                  },
                  amount: 1,
                  totalPriceInclVat: priceObj,
                },
              ],
            },
          ],
        };

        const transactionService = new TransactionService(manager);
        const { valid, context } = await transactionService.verifyTransaction(req);
        if (!valid || !context) {
          throw new Error('Failed to verify shared organ sale transaction.');
        }
        const transaction = await transactionService.createTransaction(req, context);

        await new BalanceService(manager).updateBalances({ ids: [buyer.id, sellerOrgan.id] });

        return {
          ok: true,
          transactionId: transaction.id,
          buyerId: buyer.id,
          sellerOrganId: sellerOrgan.id,
          posOrganId: posOrgan.id,
          posId: posRevision.pointOfSaleId,
          priceCents,
        };
      });
      emitJson(result);
    });
}
