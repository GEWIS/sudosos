import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { getVerifyEnv, runScenario, type ArrangedUserResult } from '../fixtures/scenario';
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

/** One entry the `ledger-history` Scenario command created, signed from the account's view. */
export interface FixtureEntry {
  key: `transaction-${number}` | `transfer-${number}`;
  kind: LedgerKind;
  cents: number;
  createdAt: string;
}

/** `ledger-history` output. `entries` are oldest first. */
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

/** Row label per kind, from the kinds table, for the names the fixture uses. */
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

/** An English ledger amount with an implied credit sign and a visible debit sign. */
export function signed(cents: number): string {
  const sign = cents < 0 ? '−' : '';
  return `€\u00a0${sign}${(Math.abs(cents) / 100).toFixed(2)}`;
}

/** An amount without a sign, as totals and line amounts show it. */
export function plain(cents: number): string {
  return `\u20ac${(Math.abs(cents) / 100).toFixed(2)}`;
}

export function idOf(key: string): number {
  return Number(key.slice(key.indexOf('-') + 1));
}

/** Semantic (ARIA) handles for the wallet's `/activity` page and its entry dialog. */
export class ActivityDriver extends WalletSessionDriver {
  constructor(readonly tab: Page) {
    super(tab);
  }

  /** Arrange a wallet user that can sign in locally (members included). */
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
      '--test-login',
    ]);
    return { id: result.user.id, email, password: result.credentials.password };
  }

  history(id: number, ...options: string[]) {
    return runScenario<LedgerHistory>(['ledger-history', '--id', String(id), ...options]);
  }

  deletePurchase(key: string) {
    return runScenario<{ ok: true }>(['ledger-delete', '--transaction', String(idOf(key))]);
  }

  async signIn(user: { email: string; password: string }) {
    await this.open('/login');
    expect((await this.loginLocally(user.email, user.password)).ok()).toBeTruthy();
    await expect(this.tab.getByTestId('balance')).toBeVisible();
  }

  /** Open `/activity` with a full page load. */
  async openActivity(search = '') {
    await this.open(`/activity${search}`);
  }

  /** The activity card. `includeHidden` also finds it behind an open dialog. */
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

  /** The detail's `term` and its `definition`, as the dialog lists them. */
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

  /** Rows of the home page's recent activity preview. */
  homeRows() {
    return this.tab.getByRole('list', { name: 'Recent activity' }).getByRole('listitem');
  }

  scrollY() {
    return this.tab.evaluate(() => window.scrollY);
  }

  searchParam(name: string) {
    return new URL(this.tab.url()).searchParams.get(name);
  }

  /** Proof at the current width and, by default, at 390×844. */
  async proof(name: string, { currentWidthOnly = false } = {}) {
    // A dialog fades in; capture it once its animation has finished.
    await this.tab.waitForFunction(() =>
      document.getAnimations().every((animation) => animation.playState !== 'running'),
    );
    const screenshots = path.join(getVerifyEnv().proofDir, 'screenshots');
    await this.tab.screenshot({ path: path.join(screenshots, `${name}.png`), animations: 'disabled' });
    if (currentWidthOnly) return;
    const viewport = this.tab.viewportSize();
    await this.tab.setViewportSize({ width: 390, height: 844 });
    try {
      await this.tab.screenshot({ path: path.join(screenshots, `${name}-phone.png`), animations: 'disabled' });
    } finally {
      if (viewport) await this.tab.setViewportSize(viewport);
    }
  }
}
