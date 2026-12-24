import { createHmac } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { getVerifyEnv, runScenario, scenario, type ArrangedUserResult } from '../fixtures/scenario';
import { WalletSessionDriver } from './session-drivers';

export interface Attempt {
  id: number;
  stripeId: string;
}
interface Ledger {
  ok: boolean;
  balance: number;
  cached?: number;
  intents: number;
  credits: number;
  deposits: (Attempt & {
    states: number[];
    amount: number;
    transfer: number | null;
    matching: number[];
  })[];
}
export const email = 'wallet@example.test';
export const { walletUrl, backendUrl } = getVerifyEnv();
export const money = (cents: number) =>
  `${cents < 0 ? '-' : ''}\u20ac${(Math.abs(cents) / 100).toFixed(2)}`;
export const body = (amount: number) => ({ amount: { amount, currency: 'EUR', precision: 2 } });

export async function ledger(id: number, balance: number, attempts = 0, intents = attempts) {
  const live = await runScenario<{ balanceCents: number }>(['inspect-user', '--id', String(id)]);
  expect(live.balanceCents).toBe(balance);
  const result = await runScenario<Ledger>([
    'verify-balances',
    '--user-id',
    String(id),
    '--wallet',
  ]);
  expect(result).toMatchObject({ ok: true, balance, intents });
  if (balance || result.cached !== undefined) expect(result.cached).toBe(balance);
  expect(result.deposits).toHaveLength(attempts);
  for (const deposit of result.deposits) {
    if (deposit.states.includes(3)) {
      expect(deposit.transfer).toBeGreaterThan(0);
      expect(deposit.matching).toEqual([deposit.transfer]);
    } else expect(deposit).toMatchObject({ transfer: null, matching: [] });
  }
  return result;
}

export async function deliver(
  { stripeId }: Attempt,
  state = 'succeeded',
  status = 204,
  service = process.env.NAME,
) {
  const payload = JSON.stringify({
    id: `evt_${stripeId}_${state}`,
    type: `payment_intent.${state}`,
    data: { object: { id: stripeId, metadata: { service } } },
  });
  const t = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET ?? '')
    .update(`${t}.${payload}`)
    .digest('hex');
  const res = await fetch(`${backendUrl}/stripe/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Stripe-Signature': `t=${t},v1=${status === 400 ? 'invalid' : signature}`,
    },
    body: payload,
  });
  expect(res.status).toBe(status);
}

export class BalanceDriver extends WalletSessionDriver {
  readonly requests: string[];
  expectedPosts = 0;
  confirmations = 0;
  constructor(readonly tab: Page) {
    super(tab);
    this.requests = this.recordApiRequests().requests;
  }
  async login(balance = 0, type = 'LOCAL_USER', ...options: string[]) {
    const result = await runScenario<ArrangedUserResult>([
      'arrange-user',
      '--email',
      email,
      '--type',
      type,
      '--balance',
      String(balance),
      ...options,
    ]);
    if (type === 'LOCAL_USER' || type === 'LOCAL_ADMIN') {
      await this.open('/login');
      expect((await this.loginLocally(email, result.credentials.password)).ok()).toBeTruthy();
    } else {
      await this.signInMock(result.user.id);
    }
    await this.balance(balance);
    return result.user.id;
  }
  async balance(cents: number) {
    await expect(this.tab.getByTestId('balance')).toHaveText(money(cents));
  }
  items() {
    return this.tab.getByRole('list', { name: 'Recent activity' }).getByRole('listitem');
  }
  amount() {
    return this.field('Top-up amount');
  }
  async custom(value: string) {
    await this.amount().fill(value);
  }
  async refresh() {
    await this.tab.waitForLoadState('networkidle');
    const balances = this.tab.waitForRequest('**/balances');
    await this.tab.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
    return balances;
  }
  async create(cents: number | 'custom' = 2000, double = false): Promise<Attempt> {
    if (cents !== 'custom') await this.custom((cents / 100).toFixed(2));
    this.expectedPosts++;
    const button = this.button('Top up');
    const response = this.tab.waitForResponse('**/stripe/deposits');
    if (double) await button.dblclick();
    else await button.click();
    const result = await response;
    expect(result.status()).toBe(201);
    const { id, stripeId } = await result.json();
    await expect(this.button('Confirm payment')).toBeEnabled();
    return { id, stripeId };
  }
  async confirm(attempt: Attempt) {
    this.confirmations++;
    await this.button('Confirm payment').click();
    await expect(this.tab).toHaveURL(`${walletUrl}/?depositId=${attempt.id}`);
  }
  async start(cents: number | 'custom' = 2000, double = false) {
    const attempt = await this.create(cents, double);
    await this.confirm(attempt);
    return attempt;
  }
  async posted(cents: number) {
    await expect(this.status(/Top-up confirmed/)).toContainText(money(cents));
  }
  async settle(
    id: number,
    attempt: Attempt,
    balance: number,
    amount: number,
    states: number[],
    count = 1,
  ) {
    await this.posted(amount);
    await this.balance(balance);
    const result = await ledger(id, balance, count);
    const deposit = result.deposits.at(-1);
    expect(deposit).toMatchObject({ ...attempt, states, amount });
    const receipt = await this.tab.request.get(`${backendUrl}/stripe/deposits/${attempt.id}`, {
      headers: { Authorization: `Bearer ${await this.storedToken()}` },
    });
    expect(await receipt.json()).toMatchObject({
      id: attempt.id,
      transferId: deposit?.transfer,
      status: 'POSTED',
    });
    return result;
  }
  async maintenance(fn: () => Promise<void>) {
    await scenario.setMaintenance(true);
    try {
      await this.open(this.pathname() + this.search());
      await expect(this.status(/in maintenance/)).toBeVisible();
      await expect(this.button('Top up')).toHaveCount(0);
      await fn();
    } finally {
      await scenario.setMaintenance(false);
    }
    await this.open(this.pathname() + this.search());
  }
}
