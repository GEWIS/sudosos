import { expect, type Locator, type Page, type Response } from '@playwright/test';
import { saveProof } from '../fixtures/proof';
import { getVerifyEnv } from '../fixtures/scenario';
import { decodeJwt, WalletSessionDriver, type DecodedWalletToken } from './session-drivers';

export const PAIRING_SESSIONS_PATH = '/authentication/till-pairing/sessions';
export const PAIRING_CONFIRM_PATH = '/authentication/till-pairing/confirm';

export interface CreatedPairing {
  sessionId: string;
  deviceSecret: string;
  code: string;
  pairUrl: string;
  expiresAt: string;
}

export interface StoredTillToken {
  token: string;
  expires: string;
}

export interface ApiAnswer {
  method: string;
  path: string;
  status: number;
  body: string;
}

export interface RecordedTraffic {
  requests: string[];
  authorizations: string[];
  answers: () => Promise<ApiAnswer[]>;
}

function apiPath(url: string): string | null {
  const { pathname } = new URL(url);
  return pathname.startsWith('/api/v1/') ? pathname.slice('/api/v1'.length) : null;
}

export function recordTraffic(page: Page): RecordedTraffic {
  const requests: string[] = [];
  const authorizations: string[] = [];
  const pending: Array<Promise<ApiAnswer>> = [];
  page.on('request', (request) => {
    const path = apiPath(request.url());
    if (path === null) return;
    requests.push(`${request.method()} ${path}`);
    const { authorization } = request.headers();
    if (authorization) authorizations.push(authorization);
  });
  page.on('response', (response) => {
    const path = apiPath(response.url());
    if (path === null) return;
    const answer = { method: response.request().method(), path, status: response.status() };
    pending.push(
      response.text().then(
        (body) => ({ ...answer, body }),
        () => ({ ...answer, body: '' }),
      ),
    );
  });
  return { requests, authorizations, answers: () => Promise.all(pending) };
}

export function displayedAs(code: string): string {
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}

export function wrongCodeFor(code: string): string {
  return code === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA';
}

export function tokenUserType(token: string): string | undefined {
  const { user } = decodeJwt(token) as DecodedWalletToken & { user?: { type?: string } };
  return user?.type;
}

export function withExpiry(token: string, epochSeconds: number): string {
  const [header, , signature] = token.split('.');
  const payload = { ...decodeJwt(token), exp: epochSeconds };
  return [header, Buffer.from(JSON.stringify(payload)).toString('base64url'), signature].join('.');
}

export class TillDriver {
  private readonly page: Page;
  private loads = 0;

  public constructor(page: Page) {
    this.page = page;
    page.on('load', () => {
      this.loads += 1;
    });
  }

  public async open(): Promise<void> {
    await this.page.goto(getVerifyEnv().posUrl);
  }

  public async openUnpaired(): Promise<CreatedPairing> {
    const [pairing] = await Promise.all([this.nextPairing(), this.open()]);
    await this.expectCode(pairing);
    return pairing;
  }

  public async nextPairing(): Promise<CreatedPairing> {
    const response = await this.page.waitForResponse(
      (candidate) =>
        apiPath(candidate.url()) === PAIRING_SESSIONS_PATH &&
        candidate.request().method() === 'POST' &&
        candidate.status() === 201,
    );
    return (await response.json()) as CreatedPairing;
  }

  public async holdToken(token: string): Promise<void> {
    const seedUrl = new URL('/seed-till-token', getVerifyEnv().posUrl).toString();
    const stored: StoredTillToken = { token, expires: String(decodeJwt(token).exp) };
    await this.page.route(seedUrl, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>Seed</title>' }),
    );
    await this.page.goto(seedUrl);
    await this.page.evaluate((value) => {
      localStorage.setItem('pos_jwt_token', value);
    }, JSON.stringify(stored));
    await this.page.unroute(seedUrl);
    this.loads = 0;
  }

  public async watchForText(text: string): Promise<() => Promise<boolean>> {
    await this.page.addInitScript((watched) => {
      new MutationObserver(() => {
        if (document.body?.textContent?.includes(watched)) {
          document.documentElement.setAttribute('data-watched-text-seen', '');
        }
      }).observe(document, { childList: true, subtree: true, characterData: true });
    }, text);
    return () =>
      this.page.evaluate(() => document.documentElement.hasAttribute('data-watched-text-seen'));
  }

  public pageLoads(): number {
    return this.loads;
  }

  public heading(name: string): Locator {
    return this.page.getByRole('heading', { name, exact: true });
  }

  public text(text: string): Locator {
    return this.page.getByText(text, { exact: true });
  }

  public qrCode(): Locator {
    return this.page.getByRole('img', { name: 'QR code to pair this till' });
  }

  public code(): Locator {
    return this.page.getByTestId('pairing-code');
  }

  public lostPairing(): Locator {
    return this.text('This till is no longer paired.');
  }

  public async expectCode({ code, pairUrl }: CreatedPairing): Promise<void> {
    const { host, pathname } = new URL(pairUrl);
    await expect(this.heading('Pair this till')).toBeVisible();
    await expect(this.qrCode()).toBeVisible();
    await expect(this.code()).toHaveText(displayedAs(code));
    await expect(this.text(`No camera? Open ${host}${pathname}`)).toBeVisible();
  }

  public async storedToken(): Promise<StoredTillToken | null> {
    return this.page.evaluate(() => {
      const raw = localStorage.getItem('pos_jwt_token');
      return raw ? (JSON.parse(raw) as { token: string; expires: string }) : null;
    });
  }

  public async personalToken(): Promise<string | null> {
    return this.page.evaluate(() => localStorage.getItem('jwt_token'));
  }

  public async saveProof(name: string): Promise<void> {
    await saveProof(this.page, name, {
      fullPage: false,
      scale: 'css',
      maskSelectors: [
        '[data-testid="pairing-code"]',
        '[data-testid="pairing-qr"]',
        '[data-proof-mask]',
      ],
    });
  }
}

export class PairingPhoneDriver extends WalletSessionDriver {
  private readonly phonePage: Page;

  public constructor(page: Page) {
    super(page);
    this.phonePage = page;
  }

  public till(name: string): Locator {
    return this.phonePage.getByRole('radio', { name, exact: true });
  }

  public tillsOf(owner: string): Locator {
    return this.phonePage.getByRole('group', { name: owner, exact: true }).getByRole('radio');
  }

  public message(text: string): Locator {
    return this.phonePage.getByText(text, { exact: true });
  }

  public async submitCode(code: string): Promise<Response> {
    await this.field('Code on the till').fill(code);
    return this.submitAndWait('Pair till', 'POST', PAIRING_CONFIRM_PATH);
  }

  public async saveProof(name: string): Promise<void> {
    await saveProof(this.phonePage, name, { scale: 'css' });
  }
}

async function postJson(path: string, body?: unknown, token?: string): Promise<globalThis.Response> {
  return fetch(`${getVerifyEnv().backendUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

export async function createPairingViaApi(): Promise<CreatedPairing> {
  const response = await postJson(PAIRING_SESSIONS_PATH);
  expect(response.status).toBe(201);
  return (await response.json()) as CreatedPairing;
}

export async function claimViaApi(sessionId: string, deviceSecret: string): Promise<number> {
  const response = await postJson(`${PAIRING_SESSIONS_PATH}/${sessionId}/claim`, { deviceSecret });
  return response.status;
}

export async function confirmViaApi(
  body: { code: string; pointOfSaleId: number; sessionId?: string },
  token: string,
): Promise<number> {
  return (await postJson(PAIRING_CONFIRM_PATH, body, token)).status;
}
