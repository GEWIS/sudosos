import type {
  AuditLogEntryResponse,
  BaseInvoiceResponse,
  BaseTransactionResponse,
  PointOfSaleWithContainersResponse,
  TransactionResponse,
  TransferResponse,
  TransferSummaryResponse,
} from '@sudosos/api';
import type { HistoryNames } from '../hooks/history.pure';

const ANNA = { id: 1, firstName: 'Anna', lastName: 'Alpha' };
const BRAM = { id: 2, firstName: 'Bram', lastName: 'Beta' };
const EVA = { id: 3, firstName: 'Eva', lastName: 'Enter' };
const BAC = { id: 10, firstName: 'BAC', lastName: '' };
const CIE = { id: 11, firstName: 'Cie', lastName: '' };

const POINT_OF_SALE = {
  id: 5,
  name: 'Bar',
  revision: 3,
  useAuthentication: false,
};

export const SAMPLE_TRANSACTIONS: readonly BaseTransactionResponse[] = [
  {
    id: 101,
    version: 1,
    createdAt: '2026-12-21T10:00:00.000Z',
    from: ANNA,
    createdBy: ANNA,
    pointOfSale: POINT_OF_SALE,
    value: { amount: 180, currency: 'EUR', precision: 2 },
    paidByTerminal: false,
  },
  {
    id: 102,
    version: 1,
    createdAt: '2026-12-21T11:00:00.000Z',
    from: BRAM,
    createdBy: BRAM,
    pointOfSale: POINT_OF_SALE,
    value: { amount: 200, currency: 'EUR', precision: 2 },
    paidByTerminal: false,
  },
  {
    id: 103,
    version: 1,
    createdAt: '2026-12-22T09:00:00.000Z',
    from: BRAM,
    createdBy: BRAM,
    pointOfSale: POINT_OF_SALE,
    value: { amount: 200, currency: 'EUR', precision: 2 },
    paidByTerminal: false,
  },
  {
    id: 104,
    version: 1,
    createdAt: '2026-12-23T12:00:00.000Z',
    from: { id: 4, firstName: 'Carla', lastName: 'Gamma' },
    createdBy: EVA,
    pointOfSale: POINT_OF_SALE,
    value: { amount: 80, currency: 'EUR', precision: 2 },
    paidByTerminal: false,
  },
  {
    id: 105,
    version: 1,
    createdAt: '2026-12-23T13:00:00.000Z',
    from: ANNA,
    createdBy: ANNA,
    pointOfSale: POINT_OF_SALE,
    value: { amount: 200, currency: 'EUR', precision: 2 },
    paidByTerminal: true,
  },
  {
    id: 106,
    version: 1,
    createdAt: '2026-12-24T14:00:00.000Z',
    from: ANNA,
    createdBy: EVA,
    pointOfSale: POINT_OF_SALE,
    value: { amount: 300, currency: 'EUR', precision: 2 },
    paidByTerminal: false,
  },
  {
    id: 107,
    version: 1,
    createdAt: '2026-12-24T15:00:00.000Z',
    from: BRAM,
    createdBy: BRAM,
    pointOfSale: POINT_OF_SALE,
    value: { amount: 500, currency: 'EUR', precision: 2 },
    paidByTerminal: false,
  },
  {
    id: 108,
    version: 1,
    createdAt: '2026-12-24T16:00:00.000Z',
    from: ANNA,
    createdBy: ANNA,
    pointOfSale: POINT_OF_SALE,
    value: { amount: 120, currency: 'EUR', precision: 2 },
    paidByTerminal: false,
  },
];

export const SAMPLE_TRANSACTION: TransactionResponse = {
  id: 101,
  version: 1,
  createdAt: '2026-12-21T10:00:00.000Z',
  from: ANNA,
  createdBy: EVA,
  pointOfSale: POINT_OF_SALE,
  paidByTerminal: false,
  totalPriceInclVat: { amount: 280, currency: 'EUR', precision: 2 },
  subTransactions: [
    {
      id: 20,
      to: BAC,
      container: { id: 30, revision: 4, name: 'Drinks', public: true },
      totalPriceInclVat: { amount: 200, currency: 'EUR', precision: 2 },
      subTransactionRows: [
        {
          id: 40,
          product: {
            id: 50,
            revision: 2,
            name: 'Cola',
            priceInclVat: { amount: 100, currency: 'EUR', precision: 2 },
            vat: { id: 1, percentage: 9, hidden: false },
          },
          amount: 2,
          totalPriceInclVat: { amount: 200, currency: 'EUR', precision: 2 },
          invoiceId: null,
        },
      ],
    },
    {
      id: 21,
      to: CIE,
      container: { id: 31, revision: 1, name: 'Snacks', public: true },
      totalPriceInclVat: { amount: 80, currency: 'EUR', precision: 2 },
      subTransactionRows: [
        {
          id: 41,
          product: {
            id: 51,
            revision: 1,
            name: 'Crisps',
            priceInclVat: { amount: 80, currency: 'EUR', precision: 2 },
            vat: { id: 1, percentage: 9, hidden: false },
          },
          amount: 1,
          totalPriceInclVat: { amount: 80, currency: 'EUR', precision: 2 },
          invoiceId: null,
        },
      ],
    },
  ],
};

export const SAMPLE_POS_REVISION: PointOfSaleWithContainersResponse = {
  id: 5,
  name: 'Bar',
  revision: 3,
  useAuthentication: false,
  owner: BAC,
  user: { id: 99, firstName: 'Bar', lastName: 'Till' },
  cashierRoles: [],
  theme: null,
  themeOverride: null,
  openingCategories: { beforeAlcoholTimeId: null, fromAlcoholTimeId: null },
  containerCount: 2,
  containers: [
    {
      id: 30,
      revision: 4,
      name: 'Drinks',
      public: true,
      owner: BAC,
      products: [
        {
          id: 50,
          revision: 2,
          name: 'Cola',
          priceInclVat: { amount: 100, currency: 'EUR', precision: 2 },
          priceExclVat: { amount: 92, currency: 'EUR', precision: 2 },
          vat: { id: 1, percentage: 9, hidden: false },
          category: { id: 1, name: 'Soft drinks' },
          owner: BAC,
          image: null,
          alcoholPercentage: 0,
          preferred: false,
          priceList: false,
          featured: false,
        },
        {
          id: 52,
          revision: 1,
          name: 'Beer',
          priceInclVat: { amount: 200, currency: 'EUR', precision: 2 },
          priceExclVat: { amount: 165, currency: 'EUR', precision: 2 },
          vat: { id: 2, percentage: 21, hidden: false },
          category: { id: 2, name: 'Beer' },
          owner: BAC,
          image: null,
          alcoholPercentage: 5,
          preferred: false,
          priceList: false,
          featured: false,
        },
      ],
    },
    {
      id: 31,
      revision: 1,
      name: 'Snacks',
      public: true,
      owner: CIE,
      products: [
        {
          id: 51,
          revision: 1,
          name: 'Crisps',
          priceInclVat: { amount: 80, currency: 'EUR', precision: 2 },
          priceExclVat: { amount: 73, currency: 'EUR', precision: 2 },
          vat: { id: 1, percentage: 9, hidden: false },
          category: { id: 1, name: 'Snacks' },
          owner: CIE,
          image: null,
          alcoholPercentage: 0,
          preferred: false,
          priceList: false,
          featured: false,
        },
      ],
    },
  ],
};

export const SAMPLE_INVOICE: BaseInvoiceResponse = {
  id: 7,
  to: ANNA,
  addressee: 'Anna Alpha',
  reference: 'INV-2026-7',
  attention: '',
  description: 'Invoice',
  currentState: {
    createdAt: '2026-12-21T12:00:00.000Z',
    changedBy: EVA,
    state: 'CREATED',
  },
  history: [],
  street: 'Street 1',
  postalCode: '5600 MB',
  city: 'Eindhoven',
  country: 'NL',
  date: '2026-12-21',
  totalInclVat: { amount: 280, currency: 'EUR', precision: 2 },
};

export const SAMPLE_AUDIT_ENTRIES: readonly AuditLogEntryResponse[] = [
  {
    id: 1,
    createdAt: '2026-12-22T09:30:00.000Z',
    actorName: 'Treasurer Admin',
    action: 'transaction.update',
    entityType: 'Transaction',
    entityId: '101',
    changes: {
      fromId: { before: 1, after: 2 },
      totalPriceInclVat: {
        before: { amount: 280, currency: 'EUR', precision: 2 },
        after: { amount: 380, currency: 'EUR', precision: 2 },
      },
      rows: {
        before: [
          { toId: 10, productId: 50, revision: 2, amount: 2 },
          { toId: 11, productId: 51, revision: 1, amount: 1 },
        ],
        after: [
          { toId: 10, productId: 50, revision: 2, amount: 1 },
          { toId: 10, productId: 52, revision: 1, amount: 1 },
          { toId: 11, productId: 51, revision: 1, amount: 1 },
        ],
      },
    },
  },
];

export const SAMPLE_HISTORY_NAMES: HistoryNames = {
  users: new Map([
    [1, 'Anna Alpha'],
    [2, 'Bram Beta'],
    [10, 'BAC'],
    [11, 'Cie'],
  ]),
  products: new Map([
    ['50:2', 'Cola'],
    ['51:1', 'Crisps'],
    ['52:1', 'Beer'],
  ]),
  pointsOfSale: new Map([[5, 'Bar']]),
};

export const SAMPLE_TRANSFERS: readonly TransferResponse[] = [
  {
    id: 201,
    createdAt: '2026-11-21T10:00:00.000Z',
    description: 'Top-up',
    amountInclVat: { amount: 2000, currency: 'EUR', precision: 2 },
    from: undefined,
    to: ANNA,
    deposit: { id: 1, stripeId: 'pi_1' } as never,
  },
  {
    id: 202,
    createdAt: '2026-11-21T11:00:00.000Z',
    description: 'Fine',
    amountInclVat: { amount: 500, currency: 'EUR', precision: 2 },
    from: BRAM,
    to: undefined,
    fine: {
      id: 3,
      amount: { amount: 500, currency: 'EUR', precision: 2 },
      user: BRAM,
      referenceDate: '2026-11-21',
    } as never,
  },
  {
    id: 203,
    createdAt: '2026-11-21T12:00:00.000Z',
    description: 'Waiver',
    amountInclVat: { amount: 300, currency: 'EUR', precision: 2 },
    from: undefined,
    to: BRAM,
    waivedFines: { fines: [] } as never,
  },
  {
    id: 204,
    createdAt: '2026-11-21T13:00:00.000Z',
    description: 'Payout',
    amountInclVat: { amount: 1000, currency: 'EUR', precision: 2 },
    from: { id: 4, firstName: 'Carla', lastName: 'Gamma' },
    to: undefined,
    payoutRequest: { id: 4, amount: { amount: 1000, currency: 'EUR', precision: 2 } } as never,
  },
  {
    id: 205,
    createdAt: '2026-11-21T14:00:00.000Z',
    description: 'Shared cost',
    amountInclVat: { amount: 400, currency: 'EUR', precision: 2 },
    from: ANNA,
    to: { id: 4, firstName: 'Carla', lastName: 'Gamma' },
  },
  {
    id: 206,
    createdAt: '2026-12-01T10:00:00.000Z',
    description: 'This month',
    amountInclVat: { amount: 750, currency: 'EUR', precision: 2 },
    from: undefined,
    to: ANNA,
    deposit: { id: 2, stripeId: 'pi_2' } as never,
  },
  {
    id: 207,
    createdAt: '2026-12-02T10:00:00.000Z',
    description: 'Refund',
    amountInclVat: { amount: 500, currency: 'EUR', precision: 2 },
    from: undefined,
    to: ANNA,
  },
  {
    id: 208,
    createdAt: '2026-12-03T10:00:00.000Z',
    description: 'Correction',
    amountInclVat: { amount: 250, currency: 'EUR', precision: 2 },
    from: ANNA,
    to: undefined,
  },
];

function aggregate(count: number, amount: number) {
  return { count, total: { amount, currency: 'EUR', precision: 2 } };
}

export const SAMPLE_SUMMARY: TransferSummaryResponse = {
  total: aggregate(7, 5450),
  deposits: aggregate(2, 2750),
  payoutRequests: aggregate(1, 1000),
  sellerPayouts: aggregate(0, 0),
  invoices: aggregate(0, 0),
  creditInvoices: aggregate(0, 0),
  fines: aggregate(1, 500),
  waivedFines: aggregate(1, 300),
  writeOffs: aggregate(0, 0),
  inactiveAdministrativeCosts: aggregate(0, 0),
  terminalPayments: aggregate(0, 0),
  paymentRequests: aggregate(0, 0),
  manualCreations: aggregate(1, 500),
  manualDeletions: aggregate(0, 0),
  reversalCreations: aggregate(0, 0),
  reversalDeletions: aggregate(0, 0),
};

export const EMPTY_SUMMARY: TransferSummaryResponse = {
  total: aggregate(0, 0),
  deposits: aggregate(0, 0),
  payoutRequests: aggregate(0, 0),
  sellerPayouts: aggregate(0, 0),
  invoices: aggregate(0, 0),
  creditInvoices: aggregate(0, 0),
  fines: aggregate(0, 0),
  waivedFines: aggregate(0, 0),
  writeOffs: aggregate(0, 0),
  inactiveAdministrativeCosts: aggregate(0, 0),
  terminalPayments: aggregate(0, 0),
  paymentRequests: aggregate(0, 0),
  manualCreations: aggregate(0, 0),
  manualDeletions: aggregate(0, 0),
  reversalCreations: aggregate(0, 0),
  reversalDeletions: aggregate(0, 0),
};
