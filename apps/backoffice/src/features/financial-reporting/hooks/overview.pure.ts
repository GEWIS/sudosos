import {
  CREDITED_TRANSFER_CATEGORIES,
  DEBITED_TRANSFER_CATEGORIES,
  STRIPE_TRANSFER_CATEGORIES,
  type FinancialOverview,
  type TransferCategory,
} from '@sudosos/api';

export interface SidedAmount {
  creditCents?: number;
  debitCents?: number;
}

export interface OverviewCategory extends SidedAmount {
  category: TransferCategory;
}

export type OverviewRowKey =
  | 'stripe'
  | 'sellerPayouts'
  | 'invoices'
  | 'fines'
  | 'inactiveCosts'
  | 'writeOffs'
  | 'payoutRequests'
  | 'manual'
  | 'reversals';

export interface OverviewRow extends SidedAmount {
  key: OverviewRowKey;
  categories: readonly OverviewCategory[];
}

export interface OverviewBalance {
  sudososCents: number;
  correctionCents: number;
  cents: number;
}

export interface OverviewTable {
  opening: OverviewBalance;
  sections: readonly (readonly OverviewRow[])[];
  total: { creditCents: number; debitCents: number };
  closing: OverviewBalance;
  unexplainedCents: number;
}

interface RowDefinition {
  key: OverviewRowKey;
  categories: readonly TransferCategory[];
}

export const OVERVIEW_SECTIONS: readonly (readonly RowDefinition[])[] = [
  [
    { key: 'stripe', categories: STRIPE_TRANSFER_CATEGORIES },
    { key: 'sellerPayouts', categories: ['sellerPayout'] },
  ],
  [
    { key: 'invoices', categories: ['invoice', 'creditInvoice'] },
    { key: 'fines', categories: ['fine', 'waivedFines'] },
    { key: 'inactiveCosts', categories: ['inactiveAdministrativeCost'] },
    { key: 'writeOffs', categories: ['writeOff'] },
    { key: 'payoutRequests', categories: ['payoutRequest'] },
  ],
  [
    { key: 'manual', categories: ['manualCreation', 'manualDeletion'] },
    { key: 'reversals', categories: ['reversalCreation', 'reversalDeletion'] },
  ],
];

const DEFINITIONS = [...CREDITED_TRANSFER_CATEGORIES, ...DEBITED_TRANSFER_CATEGORIES];
const CREDITED: ReadonlySet<TransferCategory> = new Set(
  CREDITED_TRANSFER_CATEGORIES.map(({ category }) => category),
);

export function balanceCents({ creditCents = 0, debitCents = 0 }: SidedAmount): number {
  return creditCents - debitCents;
}

function sumSide(amounts: readonly SidedAmount[], side: keyof SidedAmount): number | undefined {
  const values = amounts.flatMap((amount) => amount[side] ?? []);
  return values.length === 0 ? undefined : values.reduce((total, cents) => total + cents, 0);
}

function categoryCents({ summary, stripe }: FinancialOverview): Map<TransferCategory, number> {
  const cents = new Map(
    DEFINITIONS.map(({ category, summaryKey }) => [category, summary[summaryKey].total.amount]),
  );
  if (stripe) {
    for (const category of STRIPE_TRANSFER_CATEGORIES) {
      cents.set(category, stripe.totals.byCategory[category]);
    }
  }
  return cents;
}

function balance(sudososCents: number, correctionCents = 0): OverviewBalance {
  return { sudososCents, correctionCents, cents: sudososCents + correctionCents };
}

export function buildOverviewTable(overview: FinancialOverview): OverviewTable {
  const cents = categoryCents(overview);
  const sections = OVERVIEW_SECTIONS.map((rows) =>
    rows.map(({ key, categories }): OverviewRow => {
      const amounts = categories.map((category): OverviewCategory => {
        const amount = cents.get(category) ?? 0;
        return CREDITED.has(category)
          ? { category, creditCents: amount }
          : { category, debitCents: amount };
      });
      return {
        key,
        categories: amounts,
        creditCents: sumSide(amounts, 'creditCents'),
        debitCents: sumSide(amounts, 'debitCents'),
      };
    }),
  );
  const rows = sections.flat();
  const total = {
    creditCents: sumSide(rows, 'creditCents') ?? 0,
    debitCents: sumSide(rows, 'debitCents') ?? 0,
  };
  const opening = balance(overview.openingCents, overview.stripe?.openingCorrectionCents);
  const closing = balance(overview.closingCents, overview.stripe?.closingCorrectionCents);
  return {
    opening,
    sections,
    total,
    closing,
    unexplainedCents: closing.cents - (opening.cents + balanceCents(total)),
  };
}
