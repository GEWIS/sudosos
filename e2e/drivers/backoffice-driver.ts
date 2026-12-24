import { expect, type Page, type Request, type Response } from '@playwright/test';
import { saveProof, settlePage, type ProofOptions } from '../fixtures/proof';
import { getVerifyEnv } from '../fixtures/scenario';
import { decodeJwt, type DecodedWalletToken } from './session-drivers';

export interface RecordedApiResponse {
  method: string;
  path: string;
  status: number;
}

export interface RecordedApiRequestHeader {
  method: string;
  path: string;
  authorization: string | undefined;
}

export class BackofficeDriver {
  private readonly page: Page;

  public constructor(page: Page) {
    this.page = page;
  }

  public async open(path = '/backoffice'): Promise<void> {
    await this.page.goto(new URL(path, getVerifyEnv().backofficeUrl).toString());
  }

  public async openWallet(path = '/'): Promise<void> {
    await this.page.goto(new URL(path, getVerifyEnv().walletUrl).toString());
  }

  public pathname(): string {
    return new URL(this.page.url()).pathname;
  }

  public search(): string {
    return new URL(this.page.url()).search;
  }

  public hash(): string {
    return new URL(this.page.url()).hash;
  }

  public heading(name: string | RegExp, options?: { level?: 1 | 2 | 3 | 4 | 5 | 6 }) {
    return this.page.getByRole('heading', {
      name,
      exact: typeof name === 'string',
      level: options?.level,
    });
  }

  public button(name: string | RegExp) {
    return this.page.getByRole('button', { name, exact: typeof name === 'string' });
  }

  public link(name: string | RegExp) {
    return this.page.getByRole('link', { name, exact: typeof name === 'string' });
  }

  public field(label: string) {
    return this.page.getByLabel(label, { exact: true });
  }

  public alert() {
    return this.page.getByRole('alert');
  }

  public status(text?: string | RegExp) {
    const base = this.page.getByRole('status');
    return text === undefined ? base : base.filter({ hasText: text });
  }

  public banner() {
    return this.page.getByRole('banner');
  }

  public main() {
    return this.page.getByRole('main');
  }

  public footer() {
    return this.page.getByRole('contentinfo');
  }

  public footerNav() {
    return this.footer().getByRole('navigation', { name: /^(Footer|Voettekst)$/ });
  }

  public sidebar() {
    return this.page.getByRole('complementary');
  }

  public sidebarNav() {
    return this.page.getByRole('navigation', {
      name: /^(Backoffice navigation|Backoffice-navigatie)$/,
    });
  }

  public dialog(name?: string | RegExp) {
    if (name === undefined) return this.page.getByRole('dialog');
    return this.page.getByRole('dialog', { name, exact: typeof name === 'string' });
  }

  public drawerDialog() {
    return this.dialog(/^(Navigation|Navigatie)$/);
  }

  public emptyCard() {
    return this.page.getByTestId('backoffice-empty-card');
  }

  public loadingCard() {
    return this.page.getByTestId('backoffice-loading-card');
  }

  public accountMenu() {
    return this.page.getByRole('button', { name: /^(Signed in as |Ingelogd als )/ });
  }

  public phoneMenu() {
    return this.button('Menu');
  }

  public menu() {
    return this.page.getByRole('menu');
  }

  public menuItem(name: string | RegExp) {
    return this.page.getByRole('menuitem', { name, exact: typeof name === 'string' });
  }

  public menuRadioItem(name: string | RegExp) {
    return this.page.getByRole('menuitemradio', { name, exact: typeof name === 'string' });
  }

  public async openAccountMenu(): Promise<void> {
    const account = this.accountMenu();
    await expect(account.or(this.phoneMenu())).toBeVisible();
    await ((await account.isVisible()) ? account : this.phoneMenu()).click();
    await expect(this.menu()).toBeVisible();
  }

  public async clickAccountItem(name: string | RegExp): Promise<void> {
    await this.openAccountMenu();
    await this.menuItem(name).click();
  }

  public async signOut(): Promise<void> {
    await this.clickAccountItem(/^(Sign out|Uitloggen)$/);
  }

  public openNavButton() {
    return this.page.getByRole('button', { name: /^(Open navigation|Navigatie openen)$/ });
  }

  public closeNavButton() {
    return this.page.getByRole('button', { name: /^(Close navigation|Navigatie sluiten)$/ });
  }

  public async openMobileDrawer(): Promise<void> {
    await this.openNavButton().click();
    await expect(this.drawerDialog()).toBeVisible();
  }

  public async closeMobileDrawer(method: 'button' | 'escape' = 'button'): Promise<void> {
    if (method === 'escape') {
      await this.page.keyboard.press('Escape');
    } else {
      await this.closeNavButton().click();
    }
    await expect(this.drawerDialog()).toHaveCount(0);
  }

  public async switchLanguage(label: 'English' | 'Nederlands'): Promise<void> {
    const languageButton = this.page.getByRole('button', { name: /^(Language|Taal):/ });
    await expect(languageButton.or(this.phoneMenu())).toBeVisible();
    if (await languageButton.isVisible()) {
      await languageButton.click();
    } else {
      await this.phoneMenu().click();
    }
    await this.menuRadioItem(label).click();
  }

  public async setColorMode(mode: 'light' | 'dark'): Promise<void> {
    const darkToggle = this.page.getByRole('button', {
      name: /^(Switch to dark mode|Donkere modus aanzetten)$/,
    });
    const lightToggle = this.page.getByRole('button', {
      name: /^(Switch to light mode|Lichte modus aanzetten)$/,
    });
    const desktopToggle = mode === 'dark' ? darkToggle : lightToggle;
    const oppositeToggle = mode === 'dark' ? lightToggle : darkToggle;

    if (await desktopToggle.isVisible()) {
      await desktopToggle.click();
    } else if (!(await oppositeToggle.isVisible())) {
      await this.phoneMenu().click();
      const targetRadio =
        mode === 'dark' ? /^(Dark|Donker)$/ : /^(Light|Licht)$/;
      await this.menuRadioItem(targetRadio).click();
    }
    await expect.poll(() => this.isDarkMode()).toBe(mode === 'dark');
  }

  public isDarkMode(): Promise<boolean> {
    return this.page.evaluate(() => document.documentElement.classList.contains('dark'));
  }

  public hasHorizontalOverflow(): Promise<boolean> {
    return this.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  }

  public ldapToggleButton() {
    return this.button('Sign in with GEWIS LDAP');
  }

  public async signInWithGewisLdap(accountName: string, password: string): Promise<Response> {
    const toggle = this.ldapToggleButton();
    const accountField = this.field('GEWIS account name');
    await accountField.or(toggle).first().waitFor({ state: 'visible' });
    if (!(await accountField.isVisible()) && (await toggle.isVisible())) {
      await toggle.click();
      await expect(accountField).toBeVisible();
    }
    await accountField.fill(accountName);
    await this.field('Password').fill(password);
    const [response] = await Promise.all([
      this.page.waitForResponse(
        (res) =>
          new URL(res.url()).pathname.replace('/api/v1', '') === '/authentication/gewis/ldap' &&
          res.request().method() === 'POST',
      ),
      this.button('Sign in').click(),
    ]);
    return response;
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

  public async storeToken(rawToken: string): Promise<void> {
    const claims = decodeJwt(rawToken);
    await this.page.evaluate(
      ({ token, expires }) => {
        localStorage.setItem('jwt_token', JSON.stringify({ token, expires }));
      },
      { token: rawToken, expires: String(claims.exp ?? 0) },
    );
  }

  public recordApiTraffic(): {
    requests: string[];
    headers: RecordedApiRequestHeader[];
    responses: RecordedApiResponse[];
    stop: () => void;
  } {
    const requests: string[] = [];
    const headers: RecordedApiRequestHeader[] = [];
    const responses: RecordedApiResponse[] = [];
    const onRequest = (request: Request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/v1/')) {
        const apiPath = url.pathname.replace('/api/v1', '');
        requests.push(`${request.method()} ${apiPath}`);
        headers.push({
          method: request.method(),
          path: apiPath,
          authorization: request.headers().authorization,
        });
      }
    };
    const onResponse = (response: Response) => {
      const url = new URL(response.url());
      if (url.pathname.startsWith('/api/v1/')) {
        responses.push({
          method: response.request().method(),
          path: url.pathname.replace('/api/v1', ''),
          status: response.status(),
        });
      }
    };
    this.page.on('request', onRequest);
    this.page.on('response', onResponse);
    return {
      requests,
      headers,
      responses,
      stop: () => {
        this.page.off('request', onRequest);
        this.page.off('response', onResponse);
      },
    };
  }

  public settle(): Promise<void> {
    return settlePage(this.page);
  }

  public saveProofScreenshot(filename: string, options: ProofOptions = {}): Promise<string> {
    return saveProof(this.page, filename, { expandViewport: true, maskTimestamps: true, ...options });
  }
}
