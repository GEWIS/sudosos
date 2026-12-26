import { expect, type Page } from '@playwright/test';
import { PROOF_TIME, saveProof } from '../fixtures/proof';
import { runScenario, type ArrangedUserResult } from '../fixtures/scenario';
import { WalletSessionDriver } from './session-drivers';

export type LedgerKind =
  | 'purchase'
  | 'purchaseForYou'
  | 'topUp'
  | 'paymentRequest'
  | 'cardPayment'
  | 'invoice'
  | 'invoiceCredit'
  | 'payout'
  | 'fine'
  | 'finesWaived'
  | 'inactivityFee'
  | 'transferIn'
  | 'transferOut'
  | 'manualCredit'
  | 'manualDebit';

export interface FixtureEntry {
  key: `transaction-${number}` | `transfer-${number}`;
  kind: LedgerKind;
  cents: number;
  createdAt: string;
}

export interface LedgerHistory {
  ok: true;
  pointOfSale: string;
  other: { id: number; name: string };
  entries: FixtureEntry[];
  sellers?: string[];
  foreignTransfer?: number;
  deletedTransfer?: number;
}

export const POINT_OF_SALE = 'Scenario Bar';
export const OTHER = 'Robin Other';
export const REQUEST = 'Borrel ticket';
export const INVOICE = 'SCN-INV-1';

export const LABELS: Record<LedgerKind, string> = {
  purchase: `Purchase at ${POINT_OF_SALE}`,
  purchaseForYou: `Purchase at ${POINT_OF_SALE}`,
  topUp: 'Top-up',
  paymentRequest: `Payment request ${REQUEST} paid`,
  cardPayment: 'Paid by card',
  invoice: `Invoice ${INVOICE}`,
  invoiceCredit: `Invoice ${INVOICE} reversed`,
  payout: 'Payout to your bank',
  fine: 'Fine',
  finesWaived: 'Fines waived',
  inactivityFee: 'Inactivity fee',
  transferIn: `From ${OTHER}`,
  transferOut: `To ${OTHER}`,
  manualCredit: 'Correction',
  manualDebit: 'Correction',
};

export function signed(cents: number): string {
  const sign = cents < 0 ? '−' : '';
  return `€\u00a0${sign}${(Math.abs(cents) / 100).toFixed(2)}`;
}

export function plain(cents: number): string {
  return `€\u00a0${(Math.abs(cents) / 100).toFixed(2)}`;
}

export function idOf(key: string): number {
  return Number(key.slice(key.indexOf('-') + 1));
}

export class ActivityDriver extends WalletSessionDriver {
  constructor(readonly tab: Page) {
    super(tab);
  }

  async arrange(email: string, type = 'MEMBER') {
    const result = await runScenario<ArrangedUserResult>([
      'arrange-user',
      '--email',
      email,
      '--type',
      type,
      '--first-name',
      'Lena',
      '--last-name',
      'Ledger',
    ]);
    return { id: result.user.id, email, password: result.credentials.password };
  }

  history(id: number, ...options: string[]) {
    return runScenario<LedgerHistory>(['ledger-history', '--id', String(id), '--now', PROOF_TIME, ...options]);
  }

  deletePurchase(key: string) {
    return runScenario<{ ok: true }>(['ledger-delete', '--transaction', String(idOf(key))]);
  }

  async signIn(user: { id: number; email: string; password: string }) {
    await this.signInMock(user.id);
    await expect(this.tab.getByTestId('balance')).toBeVisible();
  }

  async openActivity(search = '') {
    await this.open(`/activity${search}`);
  }

  card(includeHidden = false) {
    return this.tab.getByRole('region', { name: 'Activity', exact: true, includeHidden });
  }

  rows(includeHidden = false) {
    return this.card(includeHidden).getByRole('listitem', { includeHidden });
  }

  row(kind: LedgerKind, cents: number) {
    return this.rows().filter({ hasText: LABELS[kind] }).filter({ hasText: signed(cents) });
  }

  dayHeadings() {
    return this.card().getByRole('heading', { level: 2 });
  }

  pages() {
    return this.tab.getByRole('navigation', { name: 'Pages' });
  }

  pageStatus(page: number, pages: number) {
    return this.pages().getByText(`Page ${page} of ${pages}`);
  }

  period() {
    return this.tab.getByRole('combobox', { name: 'Period' });
  }

  async choosePeriod(name: string) {
    await this.period().click();
    await this.tab.getByRole('option', { name }).click();
  }

  dialog(name?: string) {
    return this.tab.getByRole('dialog', name === undefined ? undefined : { name, exact: true });
  }

  detailHeading(name: string) {
    return this.dialog(name).getByRole('heading', { name, exact: true });
  }

  async expectField(term: string, definition: string | RegExp) {
    const label = this.dialog().getByText(term, { exact: true }).and(this.dialog().getByRole('term'));
    const field = label.locator('xpath=following-sibling::dd[1]');
    await expect(label).toBeVisible();
    await expect(field).toBeVisible();
    await expect(field).toHaveText(definition);
  }

  async closeDialog() {
    await this.tab.keyboard.press('Escape');
    await expect(this.dialog()).toHaveCount(0);
  }

  notFound() {
    return this.detailHeading("This entry no longer exists or isn't yours");
  }

  homeRows() {
    return this.tab.getByRole('list', { name: /^(Recent activity|Last purchase)$/ }).getByRole('listitem');
  }

  listScroll() {
    return this.tab.getByTestId('activity-list').evaluate((element) => element.scrollTop);
  }

  async expectFitsWindow() {
    const overflow = await this.tab.evaluate(
      () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
    );
    expect(overflow, 'the page itself does not scroll').toBe(0);
    await expect(this.card().getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
    await expect(this.pages()).toBeInViewport({ ratio: 1 });
  }

  searchParam(name: string) {
    return new URL(this.tab.url()).searchParams.get(name);
  }

  async proof(name: string, { currentWidthOnly = false } = {}) {
    await saveProof(this.tab, name, {
      fullPage: false,
      phone: !currentWidthOnly,
      maskSelectors: ['[data-proof-mask]'],
    });
  }
}
