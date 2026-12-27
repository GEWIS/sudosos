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

import { expect } from 'chai';
import dinero from 'dinero.js';
import { DataSource } from 'typeorm';
import Database from '../../src/database/database';
import User, { UserType } from '../../src/entity/user/user';
import VatGroup from '../../src/entity/vat-group';
import ProductCategory from '../../src/entity/product/product-category';
import Product from '../../src/entity/product/product';
import ProductRevision from '../../src/entity/product/product-revision';
import Container from '../../src/entity/container/container';
import ContainerRevision from '../../src/entity/container/container-revision';
import PointOfSale from '../../src/entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../../src/entity/point-of-sale/point-of-sale-revision';
import Transaction from '../../src/entity/transactions/transaction';
import SubTransaction from '../../src/entity/transactions/sub-transaction';
import SubTransactionRow from '../../src/entity/transactions/sub-transaction-row';
import Transfer from '../../src/entity/transactions/transfer';
import SellerPayout from '../../src/entity/transactions/payout/seller-payout';
import TransactionPdfService from '../../src/service/pdf/transaction-pdf-service';
import TransferPdfService from '../../src/service/pdf/transfer-pdf-service';
import SellerPayoutPdfService from '../../src/service/pdf/seller-payout-pdf-service';
import UserReportPdfService from '../../src/service/pdf/user-report-pdf-service';
import { BuyerReport, SalesReport } from '../../src/entity/report/report';
import { BuyerReportService, SalesReportService } from '../../src/service/report-service';
import { finishTestDB } from '../helpers/test-helpers';
import { truncateAllTables } from '../helpers/database-helpers';
import { assertPdfMatchesReference } from './harness';

const BUYER_ID = 13;
const SELLER_ID = 20;
const CASHIER_ID = 101;
const POS_USER_ID = 31;

const TRANSACTION_ID = 9001;
const TRANSACTION_SUB_ID = 8001;
const TRANSACTION_ROW_START_ID = 7001;
const TRANSACTION_ROW_COUNT = 45;

const TRANSFER_ID = 4001;

const SELLER_PAYOUT_ID = 5001;
const REPORT_TRANSACTION_ID = 9002;
const REPORT_SUB_START_ID = 8201;
const REPORT_ROW_START_ID = 7101;

const PRODUCT_COUNT = 35;
const PRODUCT_PRICES = [121, 109, 50];
const PRODUCT_VAT_RATES = [21, 9, 0];
const CONTAINER_ID = 1;
const POINT_OF_SALE_ID = 1;
const PRODUCT_VAT_HIGH_ID = 1;
const PRODUCT_VAT_LOW_ID = 2;
const PRODUCT_VAT_ZERO_ID = 3;
const PRODUCT_CATEGORY_ID = 1;

const FIXED_CREATED_AT = new Date('2026-03-15T12:00:00+01:00');
const REPORT_TRANSACTION_CREATED_AT = new Date('2026-03-20T12:00:00+01:00');
const PAYOUT_CREATED_AT = new Date('2026-03-31T12:00:00+02:00');
const REPORT_FROM_DATE = new Date('2026-03-01T00:00:00+01:00');
const REPORT_TILL_DATE = new Date('2026-04-01T00:00:00+02:00');

const TRANSFER_DESCRIPTION = 'Balansoverdracht <test> & "Bär\'s Café" — extra lange omschrijving voor pixelvergelijking';
const SELLER_PAYOUT_REFERENCE = 'Q1 <payout> "Bär\'s Café" & Co — afrekening 5001';
const SALES_REPORT_DESCRIPTION = 'Q1 sales & <report> "quoted" — Bär'.repeat(2);

function baseFields(createdAt: Date = FIXED_CREATED_AT) {
  return {
    createdAt,
    updatedAt: createdAt,
    version: 1,
  };
}

function makeUser(
  id: number,
  type: UserType,
  firstName: string,
  lastName: string,
  email: string,
): User {
  return Object.assign(new User(), {
    ...baseFields(),
    id,
    firstName,
    lastName,
    nickname: null,
    active: true,
    canGoIntoDebt: false,
    ofAge: true,
    email,
    deleted: false,
    type,
    tosRequired: false,
    extensiveDataProcessing: false,
    inactiveNotificationSentAt: null,
    lastSeen: null,
    expiryDate: null,
    expiryNotificationSent: false,
    productSelfService: false,
  }) as User;
}

function productName(index: number): string {
  return `Spe <prod> "${String(index).padStart(2, '0')}" & Bär's Café — extra lange productnaam`;
}

describe('Ledger PDF documents', () => {
  let connection: DataSource;

  beforeAll(async () => {
    dinero.globalLocale = 'nl-NL';
    dinero.defaultCurrency = 'EUR';
    dinero.defaultPrecision = 2;

    connection = await Database.initialize();
    await truncateAllTables(connection);

    const manager = connection.manager;

    const buyer = makeUser(
      BUYER_ID,
      UserType.MEMBER,
      'Bär <&> "Buyer" — Café',
      'O\'Connor-Zuiderveld\' "Černý" & Zn.',
      'buyer13@example.test',
    );
    const seller = makeUser(
      SELLER_ID,
      UserType.ORGAN,
      'Bär <Organ> & "Café"',
      'Zuid\'—"Černý" & Zn.',
      '',
    );
    const cashier = makeUser(
      CASHIER_ID,
      UserType.LOCAL_ADMIN,
      'Cassière <Cash> & "Bär"',
      'O\'Connor "Černý" & Zn.',
      'cashier101@example.test',
    );
    const posUser = makeUser(
      POS_USER_ID,
      UserType.POINT_OF_SALE,
      'Bär <POS> "Mobiel"',
      '& Café',
      '',
    );
    await manager.save(User, [buyer, seller, cashier, posUser]);

    const vatHigh = Object.assign(new VatGroup(), {
      ...baseFields(),
      id: PRODUCT_VAT_HIGH_ID,
      name: 'Hoog 21% <BTW> & "Bär"',
      percentage: PRODUCT_VAT_RATES[0],
      deleted: false,
      hidden: false,
    }) as VatGroup;
    const vatLow = Object.assign(new VatGroup(), {
      ...baseFields(),
      id: PRODUCT_VAT_LOW_ID,
      name: 'Laag 9% <BTW> & "Café"',
      percentage: PRODUCT_VAT_RATES[1],
      deleted: false,
      hidden: false,
    }) as VatGroup;
    const vatZero = Object.assign(new VatGroup(), {
      ...baseFields(),
      id: PRODUCT_VAT_ZERO_ID,
      name: 'BTW-vrij 0% <BTW> & "Bär"',
      percentage: PRODUCT_VAT_RATES[2],
      deleted: false,
      hidden: false,
    }) as VatGroup;
    await manager.save(VatGroup, [vatHigh, vatLow, vatZero]);
    const vatGroups = [vatHigh, vatLow, vatZero];

    const category = Object.assign(new ProductCategory(), {
      ...baseFields(),
      id: PRODUCT_CATEGORY_ID,
      name: 'Café & Bär <Speciaal>',
    }) as ProductCategory;
    await manager.save(ProductCategory, category);

    const products = Array.from({ length: PRODUCT_COUNT }, (_, index) => Object.assign(new Product(), {
      ...baseFields(),
      id: index + 1,
      currentRevision: 1,
      owner: seller,
    }) as Product);
    await manager.save(Product, products);

    const productRevisions = products.map((product, index) => Object.assign(new ProductRevision(), {
      ...baseFields(),
      product,
      revision: 1,
      name: productName(index + 1),
      priceInclVat: dinero({ amount: PRODUCT_PRICES[index % PRODUCT_PRICES.length] }),
      vat: vatGroups[index % vatGroups.length],
      category,
      alcoholPercentage: 5,
      featured: false,
      preferred: false,
      priceList: false,
    }) as ProductRevision);
    await manager.save(ProductRevision, productRevisions);

    const container = Object.assign(new Container(), {
      ...baseFields(),
      id: CONTAINER_ID,
      currentRevision: 1,
      owner: seller,
      public: true,
    }) as Container;
    await manager.save(Container, container);

    const containerRevision = Object.assign(new ContainerRevision(), {
      ...baseFields(),
      container,
      revision: 1,
      name: 'Café <Container> "Bär" & Co',
      products: productRevisions,
    }) as ContainerRevision;
    await manager.save(ContainerRevision, containerRevision);

    const pointOfSale = Object.assign(new PointOfSale(), {
      ...baseFields(),
      id: POINT_OF_SALE_ID,
      currentRevision: 1,
      owner: seller,
      user: posUser,
      themeOverride: null,
    }) as PointOfSale;
    await manager.save(PointOfSale, pointOfSale);

    const pointOfSaleRevision = Object.assign(new PointOfSaleRevision(), {
      ...baseFields(),
      pointOfSale,
      revision: 1,
      name: 'Bär <POS> "Mobiel" & Co',
      useAuthentication: false,
      containers: [containerRevision],
    }) as PointOfSaleRevision;
    await manager.save(PointOfSaleRevision, pointOfSaleRevision);

    const transaction = Object.assign(new Transaction(), {
      ...baseFields(FIXED_CREATED_AT),
      id: TRANSACTION_ID,
      from: buyer,
      createdBy: cashier,
      pointOfSale: pointOfSaleRevision,
    }) as Transaction;
    await manager.save(Transaction, transaction);

    const transactionSubTransaction = Object.assign(new SubTransaction(), {
      ...baseFields(FIXED_CREATED_AT),
      id: TRANSACTION_SUB_ID,
      to: seller,
      container: containerRevision,
      transaction,
      sellerPayoutId: null,
    }) as SubTransaction;
    await manager.save(SubTransaction, transactionSubTransaction);

    const transactionRows = Array.from({ length: TRANSACTION_ROW_COUNT }, (_, index) => (
      Object.assign(new SubTransactionRow(), {
        ...baseFields(FIXED_CREATED_AT),
        id: TRANSACTION_ROW_START_ID + index,
        product: productRevisions[(index * 11) % PRODUCT_COUNT],
        amount: (index % 5) + 1,
        subTransaction: transactionSubTransaction,
      }) as SubTransactionRow
    ));
    await manager.save(SubTransactionRow, transactionRows);

    const transfer = Object.assign(new Transfer(), {
      ...baseFields(FIXED_CREATED_AT),
      id: TRANSFER_ID,
      fromId: buyer.id,
      toId: seller.id,
      from: buyer,
      to: seller,
      amountInclVat: dinero({ amount: 123456 }),
      description: TRANSFER_DESCRIPTION,
      reversesId: null,
    }) as Transfer;
    await manager.save(Transfer, transfer);

    const sellerPayout = Object.assign(new SellerPayout(), {
      ...baseFields(PAYOUT_CREATED_AT),
      id: SELLER_PAYOUT_ID,
      requestedBy: seller,
      amount: dinero({ amount: 3310 }),
      startDate: REPORT_FROM_DATE,
      endDate: REPORT_TILL_DATE,
      reference: SELLER_PAYOUT_REFERENCE,
    }) as SellerPayout;
    await manager.save(SellerPayout, sellerPayout);

    const reportTransaction = Object.assign(new Transaction(), {
      ...baseFields(REPORT_TRANSACTION_CREATED_AT),
      id: REPORT_TRANSACTION_ID,
      from: buyer,
      createdBy: cashier,
      pointOfSale: pointOfSaleRevision,
    }) as Transaction;
    await manager.save(Transaction, reportTransaction);

    const reportSubTransactions = productRevisions.map((_, index) => (
      Object.assign(new SubTransaction(), {
        ...baseFields(REPORT_TRANSACTION_CREATED_AT),
        id: REPORT_SUB_START_ID + index,
        to: seller,
        container: containerRevision,
        transaction: reportTransaction,
        sellerPayoutId: sellerPayout.id,
      }) as SubTransaction
    ));
    await manager.save(SubTransaction, reportSubTransactions);

    const reportRows = reportSubTransactions.map((subTransaction, index) => (
      Object.assign(new SubTransactionRow(), {
        ...baseFields(REPORT_TRANSACTION_CREATED_AT),
        id: REPORT_ROW_START_ID + index,
        product: productRevisions[index],
        amount: 1,
        subTransaction,
      }) as SubTransactionRow
    ));
    await manager.save(SubTransactionRow, reportRows);
  });

  afterAll(async () => {
    await finishTestDB(connection);
  });

  it('matches the transaction multipage reference', async () => {
    const pdf = await new TransactionPdfService(connection.manager)
      .pdf(Object.assign(new Transaction(), { id: TRANSACTION_ID }));

    expect(pdf).to.be.instanceOf(Buffer);
    await assertPdfMatchesReference(pdf, 'transaction-multipage');
  });

  it('matches the transfer reference', async () => {
    const pdf = await new TransferPdfService(connection.manager)
      .pdf(Object.assign(new Transfer(), { id: TRANSFER_ID }));

    expect(pdf).to.be.instanceOf(Buffer);
    await assertPdfMatchesReference(pdf, 'transfer');
  });

  it('matches the seller payout multipage reference', async () => {
    const payout = await connection.manager.findOneOrFail(SellerPayout, {
      where: { id: SELLER_PAYOUT_ID },
      relations: { requestedBy: true },
    });
    const pdf = await new SellerPayoutPdfService(connection.manager).pdf(payout);

    expect(pdf).to.be.instanceOf(Buffer);
    await assertPdfMatchesReference(pdf, 'seller-payout-multipage');
  });

  it('matches the user sales report reference', async () => {
    const report = await new SalesReportService(connection.manager).getReport({
      forId: SELLER_ID,
      fromDate: REPORT_FROM_DATE,
      tillDate: REPORT_TILL_DATE,
    });
    report.description = SALES_REPORT_DESCRIPTION;
    const pdf = await new UserReportPdfService<SalesReport>(connection.manager).pdf(report);

    expect(pdf).to.be.instanceOf(Buffer);
    await assertPdfMatchesReference(pdf, 'user-report-sales');
  });

  it('matches the user purchase report reference', async () => {
    const report = await new BuyerReportService(connection.manager).getReport({
      forId: BUYER_ID,
      fromDate: REPORT_FROM_DATE,
      tillDate: REPORT_TILL_DATE,
    });
    const pdf = await new UserReportPdfService<BuyerReport>(connection.manager).pdf(report);

    expect(pdf).to.be.instanceOf(Buffer);
    await assertPdfMatchesReference(pdf, 'user-report-purchases');
  });
});
