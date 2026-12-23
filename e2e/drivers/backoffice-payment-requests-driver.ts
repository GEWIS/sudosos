import type { Locator, Page, Request } from '@playwright/test';
import { getVerifyEnv, loginMockViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export interface PaymentApiRequest {
  method: string;
  path: string;
  searchParams: URLSearchParams;
  body: unknown;
}

export class BackofficePaymentRequestsDriver extends BackofficeDriver {
  private readonly tab: Page;

  public constructor(page: Page) {
    super(page);
    this.tab = page;
  }

  public async signInMock(userId: number, targetPath = '/backoffice/payment-requests'): Promise<string> {
    const auth = await loginMockViaApi(userId);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(targetPath);
    return auth.token;
  }

  public async openList(search = ''): Promise<void> {
    await this.open(`/backoffice/payment-requests${search}`);
  }

  public async openDetail(uuid: string): Promise<void> {
    await this.open(`/backoffice/payment-requests/${uuid}`);
  }

  public searchParams(): URLSearchParams {
    return new URL(this.tab.url()).searchParams;
  }

  public rows(): Locator {
    return this.tab.getByRole('table').locator('tbody').getByRole('row');
  }

  public row(amount: string): Locator {
    return this.rows().filter({ hasText: amount });
  }

  public statusChip(label: 'Pending' | 'Paid' | 'Expired' | 'Cancelled'): Locator {
    return this.tab
      .getByRole('group', { name: 'Status' })
      .getByRole('button', { name: label, exact: true });
  }

  public async pickUser(label: 'Beneficiary' | 'Creator', name: string): Promise<void> {
    await this.tab.getByRole('combobox', { name: label, exact: true }).fill(name.split(' ')[0] ?? name);
    await this.tab.getByRole('option', { name: new RegExp(name) }).click();
  }

  public createButton(): Locator {
    return this.button('New payment request');
  }

  public markPaidButton(): Locator {
    return this.button('Mark paid');
  }

  public cancelButton(): Locator {
    return this.button('Cancel request');
  }

  public copyLinkButton(): Locator {
    return this.button('Copy payment link');
  }

  public async expectedShareLink(uuid: string): Promise<string> {
    return `${await this.tab.evaluate(() => window.location.origin)}/pay/${uuid}`;
  }

  public recordPaymentApi(): { requests: PaymentApiRequest[]; stop: () => void } {
    const requests: PaymentApiRequest[] = [];
    const onRequest = (request: Request) => {
      const url = new URL(request.url());
      if (!url.pathname.startsWith('/api/v1/')) return;
      requests.push({
        method: request.method(),
        path: url.pathname.replace('/api/v1', ''),
        searchParams: url.searchParams,
        body: request.postData() ? (request.postDataJSON() as unknown) : null,
      });
    };
    this.tab.on('request', onRequest);
    return { requests, stop: () => this.tab.off('request', onRequest) };
  }
}

export async function paymentApi(
  path: string,
  options: { token?: string; method?: string; body?: unknown; baseUrl?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${options.baseUrl ?? getVerifyEnv().backendUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

export async function startCheckout(uuid: string, token: string): Promise<string> {
  const response = await paymentApi(`/payment-requests/${uuid}/start`, { token, method: 'POST' });
  if (!response.ok) throw new Error(`Starting the checkout failed with ${response.status}`);
  return ((await response.json()) as { stripeId: string }).stripeId;
}

export interface SentMail {
  to: string[];
  raw: string;
}

export async function mailsTo(email: string): Promise<SentMail[]> {
  const response = await fetch(process.env.VERIFY_MAIL_URL ?? '');
  const messages = (await response.json()) as SentMail[];
  return messages.filter((message) => message.to.includes(email));
}
