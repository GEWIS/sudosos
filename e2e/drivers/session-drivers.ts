import { createHmac, randomInt } from 'node:crypto';
import { expect, type Page, type Request, type Response } from '@playwright/test';
import { getVerifyEnv, loginMockViaApi, type LocalLoginResponse } from '../fixtures/scenario';

export interface DecodedWalletToken {
  exp?: number;
  user?: { id: number; active?: boolean; extensiveDataProcessing?: boolean };
  acceptedToS?: string;
  overrideMaintenance?: boolean;
  posId?: number;
  roles?: string[];
}

export class WalletSessionDriver {
  private readonly page: Page;

  public constructor(page: Page) {
    this.page = page;
  }

  public async open(path: string): Promise<void> {
    await this.page.goto(new URL(path, getVerifyEnv().walletUrl).toString());
  }

  public pathname(): string {
    return new URL(this.page.url()).pathname;
  }

  public search(): string {
    return new URL(this.page.url()).search;
  }

  public heading(name: string | RegExp) {
    return this.page.getByRole('heading', { name });
  }

  public link(name: string | RegExp) {
    return this.page.getByRole('link', { name });
  }

  public button(name: string | RegExp) {
    return this.page.getByRole('button', { name, exact: typeof name === 'string' });
  }

  public errorAlert() {
    return this.page.getByRole('alert');
  }

  public status(text: string | RegExp) {
    return this.page.getByRole('status').filter({ hasText: text });
  }

  public field(label: string) {
    return this.page.getByLabel(label, { exact: true });
  }

  public localLoginForm() {
    return this.page.getByRole('region', { name: 'Sign in with a local account' });
  }

  public async fillLocalLogin(email: string, password: string): Promise<void> {
    const form = this.localLoginForm();
    const toggle = this.button('Local account');
    await form.or(toggle).first().waitFor({ state: 'visible' });
    if (!(await form.isVisible()) && (await toggle.isVisible())) {
      await toggle.click();
    }
    await form.getByLabel('Email', { exact: true }).fill(email);
    await form.getByLabel('Password', { exact: true }).fill(password);
  }

  public async navigateInApp(path: string): Promise<void> {
    await this.page.evaluate((target) => {
      window.history.pushState({}, '', target);
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    }, path);
  }

  public async expireStoredToken(): Promise<void> {
    await this.page.evaluate(() => {
      const raw = localStorage.getItem('jwt_token');
      if (!raw) return;
      const stored = JSON.parse(raw) as { token: string; expires: string };
      localStorage.setItem('jwt_token', JSON.stringify({ ...stored, expires: '1' }));
    });
  }

  public async submitAndWait(button: string, method: string, path: string | RegExp): Promise<Response> {
    const [response] = await Promise.all([
      this.page.waitForResponse((res) => {
        const pathname = new URL(res.url()).pathname.replace('/api/v1', '');
        const matches = typeof path === 'string' ? pathname === path : path.test(pathname);
        return matches && res.request().method() === method;
      }),
      this.button(button).click(),
    ]);
    return response;
  }

  public submitLocalLogin(): Promise<Response> {
    return this.submitAndWait('Sign in', 'POST', '/authentication/local');
  }

  public async loginLocally(email: string, password: string): Promise<Response> {
    await this.fillLocalLogin(email, password);
    return this.submitLocalLogin();
  }

  public async signInMock(userId: number, path = '/'): Promise<LocalLoginResponse> {
    const auth = await loginMockViaApi(userId);
    const expires = String(decodeJwt(auth.token).exp ?? 0);
    const walletOrigin = new URL(getVerifyEnv().walletUrl).origin;
    if (!this.page.url().startsWith(walletOrigin)) {
      await this.open('/login');
    }
    await this.page.evaluate(
      ({ token, exp }) => {
        localStorage.setItem('jwt_token', JSON.stringify({ token, expires: exp }));
      },
      { token: auth.token, exp: expires },
    );
    await this.open(path);
    return auth;
  }

  public signedInAs(name: string) {
    return this.page.getByText(`Signed in as ${name}`);
  }

  public accountMenu() {
    return this.page.getByRole('button', { name: /^Signed in as / });
  }

  public brandLink() {
    return this.page.getByRole('banner').getByRole('link', { name: 'SudoSOS', exact: true });
  }

  public phoneMenu() {
    return this.button('Menu');
  }

  public menuItem(name: string | RegExp) {
    return this.page.getByRole('menuitem', { name });
  }

  public async signOut(): Promise<void> {
    const account = this.accountMenu();
    await expect(account.or(this.phoneMenu())).toBeVisible();
    await ((await account.isVisible()) ? account : this.phoneMenu()).click();
    await this.menuItem('Sign out').click();
  }

  public async storedToken(): Promise<string | null> {
    return this.page.evaluate(() => {
      const raw = localStorage.getItem('jwt_token');
      return raw ? (JSON.parse(raw) as { token: string }).token : null;
    });
  }

  public async decodedToken(): Promise<DecodedWalletToken | null> {
    const token = await this.storedToken();
    return token ? decodeJwt(token) : null;
  }

  public consentCheckbox() {
    return this.page.getByRole('checkbox', { name: /purchase history/ });
  }

  public recordApiRequests(): { requests: string[]; stop: () => void } {
    const requests: string[] = [];
    const listener = (request: Request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/v1/')) {
        requests.push(`${request.method()} ${url.pathname.replace('/api/v1', '')}`);
      }
    };
    this.page.on('request', listener);
    return { requests, stop: () => this.page.off('request', listener) };
  }
}

export function decodeJwt(token: string): DecodedWalletToken {
  const payload = token.split('.')[1] ?? '';
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as DecodedWalletToken;
}

export async function getWithToken(path: string, token: string): Promise<number> {
  const res = await fetch(`${getVerifyEnv().backendUrl}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.status;
}

function signGewiswebToken(claims: Record<string, unknown>, secret: string): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'HS512', typ: 'JWT' })}.${encode(claims)}`;
  return `${unsigned}.${createHmac('sha512', secret).update(unsigned).digest('base64url')}`;
}

export async function signInThroughGewisweb(
  page: Page,
  driver: WalletSessionDriver,
  secret: string,
  memberId = randomInt(900_000, 999_999),
) {
  const captured: { loginUrl?: URL } = {};
  await page.route('https://gewis.nl/**', async (route) => {
    captured.loginUrl = new URL(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>GEWIS</title>' });
  });

  await driver.open('/login');
  await driver.button('Sign in with GEWIS').click();
  await expect.poll(() => captured.loginUrl?.pathname).toBe(`/user/token/${process.env.GEWISWEB_PUBLIC_TOKEN}`);
  const nonce = captured.loginUrl?.searchParams.get('nonce') ?? '';
  expect(nonce.length).toBeGreaterThan(20);

  const email = `s10-${memberId}@gewis.test`;
  const now = Math.floor(Date.now() / 1000);
  const token = signGewiswebToken(
    {
      iss: 'https://gewis.nl',
      sub: String(memberId),
      email,
      given_name: 'Gerrit',
      family_name: 'Webber',
      is_18_plus: true,
      nonce,
      iat: now,
      exp: now + 300,
    },
    secret,
  );
  return { email, token };
}
