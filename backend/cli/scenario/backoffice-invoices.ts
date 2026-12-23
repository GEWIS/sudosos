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
import DeletedInvoiceEntry from '../../src/entity/invoices/deleted-invoice-entry';
import Invoice from '../../src/entity/invoices/invoice';
import { InvoiceState } from '../../src/entity/invoices/invoice-status';
import ProductCategory from '../../src/entity/product/product-category';
import StripePaymentIntent from '../../src/entity/stripe/stripe-payment-intent';
import SubTransactionRow from '../../src/entity/transactions/sub-transaction-row';
import TerminalPayment from '../../src/entity/transactions/terminal/terminal-payment';
import Transaction from '../../src/entity/transactions/transaction';
import Transfer from '../../src/entity/transactions/transfer';
import DineroTransformer from '../../src/entity/transformer/dinero-transformer';
import User, { UserType } from '../../src/entity/user/user';
import VatGroup from '../../src/entity/vat-group';
import BalanceService from '../../src/service/balance-service';
import ContainerService from '../../src/service/container-service';
import InvoiceService from '../../src/service/invoice-service';
import InvoicePdfService from '../../src/service/pdf/invoice-pdf-service';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import ProductService from '../../src/service/product-service';
import TermsOfServiceService from '../../src/service/terms-of-service-service';
import TransactionService from '../../src/service/transaction-service';
import UserService, { AcceptTosResult } from '../../src/service/user-service';
import {
  emitJson,
  findUserByEmail,
  getUserBalanceCents,
  parseIntOption,
  setCreatedAt,
  withBackend,
} from './core';

interface ParsedSaleItem {
  rate: number;
  priceCents: number;
  qty: number;
  name: string;
}

const VALID_INVOICE_STATES: Record<string, InvoiceState> = {
  CREATED: InvoiceState.CREATED,
  SENT: InvoiceState.SENT,
  PAID: InvoiceState.PAID,
  DELETED: InvoiceState.DELETED,
};

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Backoffice invoices fixtures require NODE_ENV=test');
  }
}

function collectList(value: string, previous: string[]): string[] {
  return [...previous, value];
}

function parseItemSpec(raw: string, index: number): ParsedSaleItem {
  const parts = raw.split(':');
  if (parts.length < 2 || parts.length > 4) {
    throw new Error(
      `Invalid --item "${raw}". Expected <rate>:<priceCents>[:<qty>[:<name>]].`,
    );
  }
  const rate = Number(parts[0]);
  if (!Number.isFinite(rate) || rate < 0) {
    throw new Error(`Invalid VAT rate in --item "${raw}".`);
  }
  const priceCents = parseIntOption(parts[1], '--item priceCents');
  if (priceCents <= 0) {
    throw new Error(`--item priceCents must be positive (received "${raw}").`);
  }
  const qty = parts[2] ? parseIntOption(parts[2], '--item qty') : 1;
  if (qty <= 0) {
    throw new Error(`--item qty must be positive (received "${raw}").`);
  }
  const name = parts[3]?.trim() || `Item ${rate}% #${index + 1}`;
  return { rate, priceCents, qty, name };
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
    ...UserService.getOptions({ allowDeleted: false }),
    where: { firstName: organName, type: UserType.ORGAN, deleted: false },
  });
  if (!organ) {
    const actor = await findAdminActor(manager);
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
    const actor = await findAdminActor(manager);
    organ = (await new UserService().updateUser(organ.id, { active: true }, actor)) ?? organ;
  }
  return organ;
}

async function findOrCreateVatGroup(manager: EntityManager, percentage: number): Promise<VatGroup> {
  let group = await manager.findOne(VatGroup, {
    where: { percentage, deleted: false },
    order: { id: 'ASC' },
  });
  if (!group) {
    group = manager.create(VatGroup, {
      name: `VAT ${percentage}%`,
      percentage,
      hidden: false,
      deleted: false,
    });
    await manager.save(VatGroup, group);
  }
  return group;
}

async function findAdminActor(manager: EntityManager): Promise<User> {
  const admin = (await findUserByEmail(manager, 'admin@sudosos.nl'))
    ?? (await manager.findOne(User, {
      ...UserService.getOptions({ allowDeleted: false }),
      where: { type: UserType.LOCAL_ADMIN, deleted: false, active: true },
    }));
  if (!admin) {
    throw new Error('No admin user found; run reset first.');
  }
  return admin;
}

async function createInvoiceSale(
  manager: EntityManager,
  params: {
    buyerEmail: string;
    sellerOrganName: string;
    posName: string;
    items: ParsedSaleItem[];
    paidByTerminal: boolean;
    createdAt?: Date;
  },
) {
  let buyer = await findUserByEmail(manager, params.buyerEmail);
  if (!buyer) {
    throw new Error(`Buyer not found (${params.buyerEmail}).`);
  }
  if (buyer.type === UserType.ORGAN) {
    throw new Error(`Buyer "${params.buyerEmail}" cannot be an ORGAN account.`);
  }

  const actor = await findAdminActor(manager);
  const wasInactive = !buyer.active;
  if (wasInactive) {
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

  const totalCents = params.items.reduce((sum, item) => sum + item.priceCents * item.qty, 0);
  const buyerBalanceCents = await getUserBalanceCents(manager, buyer.id);
  if (buyerBalanceCents < totalCents && !buyer.canGoIntoDebt) {
    buyer = (await new UserService().updateUser(buyer.id, { canGoIntoDebt: true }, actor)) ?? buyer;
  }

  const sellerOrgan = await findOrCreateOrgan(manager, params.sellerOrganName);
  const [category] = await manager.find(ProductCategory, { take: 1 });
  if (!category) {
    throw new Error('No ProductCategory found; run reset first.');
  }

  const productService = new ProductService();
  const createdProducts: Array<{ productId: number; revision: number; qty: number; totalCents: number }> = [];
  for (const item of params.items) {
    const vatGroup = await findOrCreateVatGroup(manager, item.rate);
    const revision = await productService.createProduct({
      ownerId: sellerOrgan.id,
      name: item.name,
      priceInclVat: dinero({ amount: item.priceCents }).toObject(),
      vat: vatGroup.id,
      category: category.id,
      alcoholPercentage: 0,
    }, sellerOrgan);
    if (!revision) {
      throw new Error(`Failed to create product "${item.name}".`);
    }
    createdProducts.push({
      productId: revision.productId,
      revision: revision.revision,
      qty: item.qty,
      totalCents: item.priceCents * item.qty,
    });
  }

  const containerRevision = await new ContainerService().createContainer({
    ownerId: sellerOrgan.id,
    name: `${sellerOrgan.firstName} Shelf`,
    public: true,
    products: createdProducts.map((p) => p.productId),
  }, sellerOrgan);
  if (!containerRevision) {
    throw new Error(`Failed to create container for "${sellerOrgan.firstName}".`);
  }

  const posRevision = await new PointOfSaleService().createPointOfSale({
    ownerId: sellerOrgan.id,
    name: params.posName,
    containers: [containerRevision.containerId],
    useAuthentication: false,
  }, sellerOrgan);
  if (!posRevision) {
    throw new Error(`Failed to create point of sale "${params.posName}".`);
  }

  const totalObj = dinero({ amount: totalCents }).toObject();
  const req: TransactionRequest = {
    from: buyer.id,
    createdBy: buyer.id,
    totalPriceInclVat: totalObj,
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
        totalPriceInclVat: totalObj,
        subTransactionRows: createdProducts.map((p) => ({
          product: { id: p.productId, revision: p.revision },
          amount: p.qty,
          totalPriceInclVat: dinero({ amount: p.totalCents }).toObject(),
        })),
      },
    ],
  };

  const transactionService = new TransactionService(manager);
  const { valid, context } = await transactionService.verifyTransaction(req);
  if (!valid || !context) {
    throw new Error('Failed to verify invoice sale transaction.');
  }
  const transaction = await transactionService.createTransaction(req, context);

  if (params.createdAt) {
    await setCreatedAt(manager, Transaction, transaction.id, params.createdAt);
  }

  if (params.paidByTerminal) {
    const stripePaymentIntent = await manager.save(
      StripePaymentIntent,
      Object.assign(new StripePaymentIntent(), {
        stripeId: `pi_scenario_terminal_${transaction.id}`,
        amount: DineroTransformer.Instance.from(totalCents),
        paymentIntentStatuses: [],
      }),
    );
    await manager.save(
      TerminalPayment,
      Object.assign(new TerminalPayment(), {
        stripePaymentIntent,
        finalTransaction: transaction,
        createdBy: buyer,
      }),
    );
  }

  if (wasInactive) {
    await new UserService().updateUser(buyer.id, { active: false }, actor);
  }

  await new BalanceService(manager).updateBalances({ ids: [buyer.id, sellerOrgan.id] });

  return {
    transactionId: transaction.id,
    buyerId: buyer.id,
    sellerOrganId: sellerOrgan.id,
    posId: posRevision.pointOfSaleId,
    totalCents,
    paidByTerminal: params.paidByTerminal,
    createdAt: (params.createdAt ?? transaction.createdAt).toISOString(),
  };
}

/** `backoffice/invoices`: invoice sale, invoice lifecycle, drift, and inspection fixtures. */
export function register(program: Command): void {
  program
    .command('arrange-invoice-sale')
    .description(
      'Create an uninvoiced purchase with one or more VAT-rated items, optional terminal payment, and optional sale date',
    )
    .requiredOption('--buyer-email <email>', 'Buyer user email')
    .option('--seller-organ-name <name>', 'Seller organ name', 'Invoice Seller')
    .option('--pos-name <name>', 'Point of sale name', 'Invoice Till')
    .option(
      '--item <spec>',
      'Repeatable item spec <rate>:<priceCents>[:<qty>[:<name>]]',
      collectList,
      [],
    )
    .option('--paid-by-terminal', 'Mark transaction as paid via card terminal', false)
    .option('--created-at <iso>', 'Optional sale timestamp (ISO 8601)')
    .action(async (opts: {
      buyerEmail: string;
      sellerOrganName: string;
      posName: string;
      item: string[];
      paidByTerminal?: boolean;
      createdAt?: string;
    }) => {
      requireTest();
      if (opts.item.length === 0) {
        throw new Error('Provide at least one --item <rate>:<priceCents>[:<qty>[:<name>]].');
      }
      const items = opts.item.map((spec, index) => parseItemSpec(spec, index));
      let createdAt: Date | undefined;
      if (opts.createdAt) {
        createdAt = new Date(opts.createdAt);
        if (Number.isNaN(createdAt.getTime())) {
          throw new Error(`Invalid --created-at "${opts.createdAt}".`);
        }
      }

      const result = await withBackend(async ({ manager }) => {
        const sale = await createInvoiceSale(manager, {
          buyerEmail: opts.buyerEmail,
          sellerOrganName: opts.sellerOrganName,
          posName: opts.posName,
          items,
          paidByTerminal: Boolean(opts.paidByTerminal),
          createdAt,
        });
        return { ok: true, ...sale };
      });
      emitJson(result);
    });

  program
    .command('arrange-invoice')
    .description(
      'Create an invoice via InvoiceService in a given state, with optional historical transfer drift',
    )
    .requiredOption('--recipient-email <email>', 'Recipient user email')
    .requiredOption('--reference <reference>', 'Invoice reference')
    .option('--description <description>', 'Invoice description', 'Scenario invoice')
    .option('--transaction-id <id>', 'Repeatable transaction ID to invoice', collectList, [])
    .option('--amount-cents <cents>', 'Auto-create one 21% sale of this amount when no --transaction-id is passed')
    .option('--date <iso>', 'Optional invoice date (ISO 8601 or YYYY-MM-DD)')
    .option('--addressee <name>', 'Optional addressee (defaults to recipient full name)')
    .option('--attention <name>', 'Optional attention line')
    .option('--street <street>', 'Street address', 'Groene Loper 5')
    .option('--postal-code <postalCode>', 'Postal code', '5612 AE')
    .option('--city <city>', 'City', 'Eindhoven')
    .option('--country <country>', 'Country', 'Netherlands')
    .option('--state <state>', 'Target state (CREATED, SENT, PAID, DELETED)', 'CREATED')
    .option('--drift-cents <cents>', 'Optional non-zero transfer drift in integer cents')
    .option('--count <count>', 'Optional number of invoices to create in one call', '1')
    .action(async (opts: {
      recipientEmail: string;
      reference: string;
      description: string;
      transactionId: string[];
      amountCents?: string;
      date?: string;
      addressee?: string;
      attention?: string;
      street: string;
      postalCode: string;
      city: string;
      country: string;
      state: string;
      driftCents?: string;
      count: string;
    }) => {
      requireTest();
      const targetState = VALID_INVOICE_STATES[opts.state];
      if (targetState === undefined) {
        throw new Error(`Invalid --state "${opts.state}". Expected CREATED, SENT, PAID, or DELETED.`);
      }
      const driftCents = opts.driftCents !== undefined
        ? parseIntOption(opts.driftCents, '--drift-cents')
        : 0;
      const count = parseIntOption(opts.count, '--count');
      if (count <= 0) {
        throw new Error(`--count must be positive (received ${count}).`);
      }
      if (count > 1 && opts.transactionId.length > 0) {
        throw new Error('--count > 1 cannot be combined with explicit --transaction-id.');
      }
      const invoiceDate = opts.date ? new Date(opts.date) : new Date();
      if (Number.isNaN(invoiceDate.getTime())) {
        throw new Error(`Invalid --date "${opts.date}".`);
      }

      const result = await withBackend(async ({ manager }) => {
        const recipient = await findUserByEmail(manager, opts.recipientEmail);
        if (!recipient) {
          throw new Error(`Recipient not found (${opts.recipientEmail}).`);
        }
        const admin = await findAdminActor(manager);
        const invoiceService = new InvoiceService(manager);
        const addressee = opts.addressee ?? (`${recipient.firstName} ${recipient.lastName}`.trim() || recipient.email);

        const created: Array<{
          invoiceId: number;
          reference: string;
          totalCents: number;
          transferCents: number;
          transactionIds: number[];
        }> = [];

        for (let index = 0; index < count; index += 1) {
          const reference = count === 1
            ? opts.reference
            : `${opts.reference}-${String(index + 1).padStart(2, '0')}`;
          const description = count === 1
            ? opts.description
            : `${opts.description} ${index + 1}`;

          let transactionIds = opts.transactionId.map((id) => parseIntOption(id, '--transaction-id'));
          if (transactionIds.length === 0) {
            if (opts.amountCents === undefined) {
              throw new Error('Provide either --transaction-id or --amount-cents.');
            }
            const autoAmountCents = parseIntOption(opts.amountCents, '--amount-cents');
            if (autoAmountCents <= 0) {
              throw new Error(`--amount-cents must be positive (received ${autoAmountCents}).`);
            }
            const sale = await createInvoiceSale(manager, {
              buyerEmail: opts.recipientEmail,
              sellerOrganName: 'Invoice Seller',
              posName: 'Invoice Till',
              items: [{ rate: 21, priceCents: autoAmountCents, qty: 1, name: description }],
              paidByTerminal: false,
              createdAt: invoiceDate,
            });
            transactionIds = [sale.transactionId];
          }

          const transactions = await manager.find(
            Transaction,
            TransactionService.getOptions({ id: transactionIds, includeInvoice: true }),
          );
          if (transactions.length !== transactionIds.length) {
            throw new Error('One or more transaction IDs were not found.');
          }

          const totalCents = InvoiceService.calculateTransactionsTotal(transactions);

          let invoice = await invoiceService.createInvoice({
            forId: recipient.id,
            byId: admin.id,
            transactionIDs: transactionIds,
            amount: dinero({ amount: totalCents }).toObject(),
            reference,
            description,
            addressee,
            attention: opts.attention,
            street: opts.street,
            postalCode: opts.postalCode,
            city: opts.city,
            country: opts.country,
            date: invoiceDate.toISOString(),
          }, admin);

          if (targetState === InvoiceState.SENT) {
            const updated = await invoiceService.updateInvoice({
              invoiceId: invoice.id,
              byId: admin.id,
              state: InvoiceState.SENT,
            }, admin);
            if (updated) invoice = updated;
          } else if (targetState === InvoiceState.PAID) {
            await invoiceService.updateInvoice({
              invoiceId: invoice.id,
              byId: admin.id,
              state: InvoiceState.SENT,
            }, admin);
            const updated = await invoiceService.updateInvoice({
              invoiceId: invoice.id,
              byId: admin.id,
              state: InvoiceState.PAID,
            }, admin);
            if (updated) invoice = updated;
          } else if (targetState === InvoiceState.DELETED) {
            await invoiceService.updateInvoice({
              invoiceId: invoice.id,
              byId: admin.id,
              state: InvoiceState.SENT,
            }, admin);
            const deleted = await invoiceService.deleteInvoice(invoice.id, admin);
            if (deleted) invoice = deleted;
          }

          let transferCents = invoice.transfer.amountInclVat.getAmount();
          if (driftCents !== 0) {
            const driftedCents = transferCents + driftCents;
            if (driftedCents <= 0) {
              throw new Error(`Drifted transfer amount must remain positive (got ${driftedCents}).`);
            }
            // Direct repository update is required because no service can introduce historical drift.
            await manager.update(
              Transfer,
              { id: invoice.transfer.id },
              { amountInclVat: dinero({ amount: driftedCents }) },
            );
            transferCents = driftedCents;
            await new BalanceService(manager).updateBalances({ ids: [recipient.id] });
          }

          created.push({
            invoiceId: invoice.id,
            reference: invoice.reference,
            totalCents,
            transferCents,
            transactionIds,
          });
        }

        const first = created[0];
        return {
          ok: true,
          invoiceId: first.invoiceId,
          invoiceIds: created.map((entry) => entry.invoiceId),
          reference: first.reference,
          state: opts.state,
          totalCents: first.totalCents,
          transferCents: first.transferCents,
          driftCents,
          recipientId: recipient.id,
          transactionIds: first.transactionIds,
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-invoice')
    .description('Inspect invoice state, transfers, linked rows, recipient balance, and global counts')
    .option('--invoice-id <id>', 'Optional invoice ID to inspect')
    .option('--recipient-email <email>', 'Optional recipient email to inspect balance')
    .action(async (opts: { invoiceId?: string; recipientEmail?: string }) => {
      requireTest();
      const invoiceId = opts.invoiceId !== undefined
        ? parseIntOption(opts.invoiceId, '--invoice-id')
        : undefined;

      const result = await withBackend(async ({ manager }) => {
        const totalInvoiceCount = await manager.count(Invoice);
        const totalTransferCount = await manager.count(Transfer);

        const out: Record<string, unknown> = {
          ok: true,
          totalInvoiceCount,
          totalTransferCount,
        };

        if (opts.recipientEmail) {
          const recipient = await findUserByEmail(manager, opts.recipientEmail);
          out.recipientBalanceCents = recipient
            ? await getUserBalanceCents(manager, recipient.id)
            : null;
        }

        if (invoiceId !== undefined) {
          const invoice = await new InvoiceService(manager).getSingleInvoice(invoiceId, true);
          if (!invoice) {
            out.invoice = null;
          } else {
            const response = InvoiceService.asInvoiceResponse(invoice);
            const linkedRowCount = await manager.count(SubTransactionRow, {
              where: { invoice: { id: invoice.id } },
            });
            const deletedEntryCount = await manager.count(DeletedInvoiceEntry, {
              where: { invoice: { id: invoice.id } },
            });
            const recipientBalanceCents = await getUserBalanceCents(manager, invoice.to.id);
            const [latestPdf] = await new InvoicePdfService(manager).getVersions(invoice.id);
            out.invoice = {
              id: invoice.id,
              reference: invoice.reference,
              description: invoice.description,
              addressee: invoice.addressee,
              attention: invoice.attention ?? null,
              street: invoice.street,
              postalCode: invoice.postalCode,
              city: invoice.city,
              country: invoice.country,
              state: response.currentState.state,
              transferCents: invoice.transfer.amountInclVat.getAmount(),
              creditTransferCents: invoice.creditTransfer
                ? invoice.creditTransfer.amountInclVat.getAmount()
                : null,
              linkedRowCount,
              deletedEntryCount,
              recipientId: invoice.to.id,
              recipientBalanceCents,
              pdfDownloadName: latestPdf?.downloadName ?? null,
              pdfHash: latestPdf?.hash ?? null,
            };
          }
        }

        return out;
      });
      emitJson(result);
    });
}
