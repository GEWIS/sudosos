import { expect, type Page } from '@playwright/test';
import { saveProof } from '../fixtures/proof';
import { getVerifyEnv, loginMockViaApi, runScenario, scenario } from '../fixtures/scenario';
import { WalletSessionDriver } from './session-drivers';

export const IBAN = 'NL22ABNA0528195913';
export const FINANCIAL = 'treasurer+wallet@example.test';
export const PRIVACY = 'privacy+wallet@example.test';
export const DECLINE = 'Disagree and request a payout';
export const DECLINE_AND_CLOSE = 'Disagree, request a payout and close my account';
export const WARNS_INACTIVE = 'Your account becomes inactive right away.';

const ADMIN_ID = 1;

export const reference = (id: number) => `SDS-PR-${String(id).padStart(4, '0')}`;
export const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });
export const bankAccount = (forId: number) => ({ forId, bankAccountName: 'Test', bankAccountNumber: IBAN });

export async function api(token: string, method: 'GET' | 'POST', path: string, body?: unknown) {
  const response = await fetch(`${getVerifyEnv().backendUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const json = response.headers.get('content-type')?.includes('json') ? (JSON.parse(text) as { code?: string }) : null;
  return { status: response.status, code: json?.code, json };
}

export const tokenOf = async (userId: number) => (await loginMockViaApi(userId)).token;
export const adminToken = () => tokenOf(ADMIN_ID);

export async function creditByTreasurer(userId: number, cents: number) {
  const result = await api(await adminToken(), 'POST', '/transfers', {
    toId: userId,
    amount: euros(cents),
    description: 'Correction by the treasurer',
  });
  expect(result.status).toBeLessThan(300);
}

export async function approve(id: number, seenCents: number) {
  return api(await adminToken(), 'POST', `/payout-requests/${id}/approve`, { amount: euros(seenCents) });
}

export async function deny(id: number) {
  return api(await adminToken(), 'POST', `/payout-requests/${id}/deny`);
}

export async function account(email: string) {
  const { user, balanceCents } = await scenario.inspectUser(email);
  return { active: user.active, deleted: user.deleted, balanceCents };
}

export async function liveBalance(userId: number) {
  const result = await runScenario<{
    ok: boolean;
    balance: number;
    deposits: Array<{ id: number; cancelledWithApi: boolean; transfer: number | null }>;
  }>(['verify-balances', '--user-id', String(userId), '--wallet']);
  expect(result.ok).toBe(true);
  return result;
}

export async function requestsOf(userId: number) {
  const { json } = await api(await adminToken(), 'GET', `/payout-requests?requestedById=${userId}`);
  return (json as unknown as { records: Array<{ id: number; status: string; closeAccount: boolean }> }).records;
}

export async function arrangeTreasurer(email: string) {
  const { user } = await scenario.arrangeUser({ email, firstName: 'Tess', lastName: 'Treasurer', type: 'MEMBER' });
  await scenario.arrangeCustomRole({
    email,
    roleName: 'Wallet payouts treasurer',
    permissions: [
      'get:all:PayoutRequest:*',
      'create:all:PayoutRequest:*',
      'update:all:PayoutRequest:*',
      'get:all:Balance:*',
    ],
  });
  return user;
}

export class PayoutsDriver extends WalletSessionDriver {
  readonly api: string[];

  constructor(readonly tab: Page) {
    super(tab);
    this.api = this.recordApiRequests().requests;
  }

  writes() {
    return this.api.filter((request) => request.startsWith('POST /payout-requests'));
  }

  title() {
    return this.tab.getByRole('heading', { name: 'Payouts', level: 1 });
  }

  balance() {
    return this.tab.getByTestId('payout-balance');
  }

  homeBalance() {
    return this.tab.getByTestId('balance');
  }

  waiting() {
    return this.tab.getByTestId('waiting-payout');
  }

  row(id: number) {
    return this.tab.getByRole('button', { name: new RegExp(`^${reference(id)}`) });
  }

  rows() {
    return this.tab.getByRole('region', { name: 'Your requests' }).getByRole('listitem');
  }

  dialog(name: string) {
    return this.tab.getByRole('dialog', { name, exact: true });
  }

  detail() {
    return this.dialog('Payout request');
  }

  async signInTo(userId: number, path = '/payouts') {
    await this.signInMock(userId, path);
  }

  async openForm(trigger = 'Request payout') {
    await this.button(trigger).click();
    await expect(this.dialog(trigger)).toBeVisible();
    return this.dialog(trigger);
  }

  async send(iban = IBAN) {
    await this.field('IBAN').fill(iban);
    const response = this.tab.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().endsWith('/payout-requests'),
    );
    await this.button('Send request').click();
    return response;
  }

  async confirmCancel() {
    const response = this.tab.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().endsWith('/cancel'),
    );
    await this.button('Yes, cancel request').click();
    return response;
  }

  async home() {
    await this.brandLink().click();
    await expect(this.homeBalance()).toBeVisible();
  }

  async offersTopup(offered: boolean) {
    if (offered) {
      await expect(this.button('Top up')).toBeVisible();
      return;
    }
    await expect(this.tab.getByText('Your account is inactive, so you cannot add money.')).toBeVisible();
    await expect(this.button('Top up')).toHaveCount(0);
  }

  profilePayoutLink() {
    return this.tab.getByRole('link', { name: 'Request a payout' });
  }

  async openDataUse() {
    const menu = this.accountMenu();
    await ((await menu.isVisible()) ? menu : this.phoneMenu()).click();
    await expect(this.menuItem('Payouts')).toHaveCount(0);
    await this.menuItem('Profile').click();
    await this.tab.getByRole('button', { name: /^(Data use|Privacy)/ }).click();
    await expect(this.tab.getByText('An account can only be closed when its balance is €0.00.')).toBeVisible();
  }

  async openFromProfile() {
    await this.openDataUse();
    await this.profilePayoutLink().click();
    await expect(this.title()).toBeVisible();
  }

  async proof(name: string, fullPage = true) {
    await saveProof(this.tab, `payouts-${name}`, { fullPage, phone: true, maskTimestamps: true });
  }
}

export async function arrangeTillSale(prefix: string) {
  const organName = `${prefix} Bar`;
  await scenario.arrangeCatalogOrgan({ name: organName });
  const vat = await scenario.arrangeVatGroup({ name: `${prefix} VAT`, percentage: 21 });
  const category = await scenario.arrangeProductCategory({ name: `${prefix} Drinks` });
  const { product } = await scenario.arrangeProduct({
    name: `${prefix} Cola`,
    organName,
    priceCents: 100,
    vatName: vat.vatGroup.name,
    categoryName: category.category.name,
  });
  const { container } = await scenario.arrangeContainer({
    name: `${prefix} Fridge`,
    organName,
    productIds: [product.id],
  });
  const { pos } = await scenario.arrangePos({ name: `${prefix} Till`, organName, containerIds: [container.id] });
  return pos.id;
}

export function setMemberId(email: string, memberId: number) {
  return runScenario<{ ok: true; memberId: number }>(['profile-member', '--email', email, '--member-id', String(memberId)]);
}
