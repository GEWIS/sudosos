import { expect, type Locator, type Page, type Response, type Route } from '@playwright/test';
import { loginMockViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

const API_PREFIX = '/api/v1';

export type ApiKeyMenuAction = 'Edit' | 'View' | 'Roll' | 'Revoke';

export class BackofficeApiKeysDriver extends BackofficeDriver {
  private readonly keysPage: Page;

  public constructor(page: Page) {
    super(page);
    this.keysPage = page;
  }

  public async signIn(userId: number, path = '/backoffice/api-keys'): Promise<string> {
    const auth = await loginMockViaApi(userId);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(path);
    return auth.token;
  }

  public async openFromSidebar(): Promise<void> {
    await this.sidebarNav().getByRole('link', { name: 'API keys', exact: true }).click();
    await expect(this.heading('API keys', { level: 1 })).toBeVisible();
  }

  public async reload(): Promise<void> {
    await this.keysPage.reload();
    await expect(this.heading('API keys', { level: 1 })).toBeVisible();
  }

  public nameButton(name: string): Locator {
    return this.main().getByRole('table').getByRole('button', { name, exact: true });
  }

  public row(name: string): Locator {
    return this.main()
      .getByRole('row')
      .filter({ has: this.keysPage.getByRole('button', { name, exact: true }) });
  }

  public async openMenuOf(name: string): Promise<Locator> {
    await this.button(`Actions for ${name}`).click();
    await expect(this.menu()).toBeVisible();
    return this.menu();
  }

  public async choose(name: string, action: ApiKeyMenuAction): Promise<Locator> {
    await this.openMenuOf(name);
    await this.menuItem(action).click();
    await expect(this.dialog()).toBeVisible();
    return this.dialog();
  }

  public async openCreate(): Promise<Locator> {
    await this.main().getByRole('button', { name: 'New API key', exact: true }).first().click();
    const dialog = this.dialog('New API key');
    await expect(dialog).toBeVisible();
    return dialog;
  }

  public scopeGroup(entity: string): Locator {
    return this.dialog().getByRole('group', { name: entity, exact: true });
  }

  public scope(action: string, entity: string): Locator {
    return this.scopeGroup(entity).getByRole('checkbox', { name: action, exact: true });
  }

  public dialogButton(name: string): Locator {
    return this.dialog().getByRole('button', { name, exact: true });
  }

  public async chooseExpiry(choice: string): Promise<void> {
    await this.dialog().getByRole('combobox', { name: 'Expires', exact: true }).click();
    await this.keysPage.getByRole('option', { name: choice, exact: true }).click();
  }

  public async submit(button: string, method: string): Promise<Response> {
    const [response] = await Promise.all([
      this.keysPage.waitForResponse(
        (res) =>
          res.request().method() === method &&
          new URL(res.url()).pathname.startsWith(`${API_PREFIX}/api-keys`),
      ),
      this.dialogButton(button).click(),
    ]);
    return response;
  }

  public secretField(): Locator {
    return this.dialog('Your new API key').getByLabel('API key', { exact: true });
  }

  public async copySecretAndFinish(): Promise<string> {
    await this.dialogButton('Copy').click();
    await expect(this.dialogButton('Copied')).toBeVisible();
    const secret = await this.keysPage.evaluate(() => navigator.clipboard.readText());
    await expect(this.secretField()).toHaveValue(secret);
    await this.dialogButton('Done').click();
    await expect(this.dialog()).toHaveCount(0);
    return secret;
  }

  public pressEscape(): Promise<void> {
    return this.keysPage.keyboard.press('Escape');
  }

  private async interceptOnce(
    method: string,
    path: RegExp,
    intercept: (route: Route) => Promise<void>,
  ): Promise<void> {
    let done = false;
    await this.keysPage.route(
      (url) => path.test(url.pathname.slice(API_PREFIX.length)),
      async (route) => {
        if (done || route.request().method() !== method) {
          await route.fallback();
          return;
        }
        done = true;
        await intercept(route);
      },
    );
  }

  public failNextCreate(): Promise<void> {
    return this.interceptOnce('POST', /^\/api-keys$/, (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '"Internal server error."' }),
    );
  }

  public loseNextRollAnswer(): Promise<void> {
    return this.interceptOnce('POST', /^\/api-keys\/\d+\/roll$/, async (route) => {
      await route.fetch();
      await route.abort('connectionreset');
    });
  }
}
