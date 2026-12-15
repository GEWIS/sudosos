import { expect, type Page, type Request, type Response } from '@playwright/test';
import { getVerifyEnv } from '../fixtures/scenario';

export interface DecodedWalletToken {
  exp?: number;
  user?: { id: number; active?: boolean };
  acceptedToS?: string;
  overrideMaintenance?: boolean;
  posId?: number;
}

/** Semantic (ARIA) handles for the wallet's sign-in screens. */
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

  /** The local account form on `/login`. */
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

  /** Navigate inside the app, as a link would, without loading the page again. */
  public async navigateInApp(path: string): Promise<void> {
    await this.page.evaluate((target) => {
      window.history.pushState({}, '', target);
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    }, path);
  }

  /** Make the stored token look expired to the client, as if its `exp` had passed. */
  public async expireStoredToken(): Promise<void> {
    await this.page.evaluate(() => {
      const raw = localStorage.getItem('jwt_token');
      if (!raw) return;
      const stored = JSON.parse(raw) as { token: string; expires: string };
      localStorage.setItem('jwt_token', JSON.stringify({ ...stored, expires: '1' }));
    });
  }

  /** Click a button and wait for the backend's answer to `method path`. */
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

  /** Submit the local form and wait for `POST /authentication/local` to answer. */
  public submitLocalLogin(): Promise<Response> {
    return this.submitAndWait('Sign in', 'POST', '/authentication/local');
  }

  /** On `/login`: fill and submit the local account form. */
  public async loginLocally(email: string, password: string): Promise<Response> {
    await this.fillLocalLogin(email, password);
    return this.submitLocalLogin();
  }

  public signedInAs(name: string) {
    return this.page.getByText(`Signed in as ${name}`);
  }

  /** The topbar account menu button (from the `sm` breakpoint up). */
  public accountMenu() {
    return this.page.getByRole('button', { name: /^Signed in as / });
  }

  /** The topbar brand (crest and wordmark), a link to the home page. */
  public brandLink() {
    return this.page.getByRole('banner').getByRole('link', { name: 'SudoSOS', exact: true });
  }

  /** The single topbar menu button on phone widths. */
  public phoneMenu() {
    return this.button('Menu');
  }

  public menuItem(name: string | RegExp) {
    return this.page.getByRole('menuitem', { name });
  }

  /** Open whichever account menu this viewport shows, then sign out. */
  public async signOut(): Promise<void> {
    const account = this.accountMenu();
    // A menu that is still animating closed keeps the page aria-hidden, so wait for either button.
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

  /** Record every backend request the page makes until `stop()` is called. */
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
