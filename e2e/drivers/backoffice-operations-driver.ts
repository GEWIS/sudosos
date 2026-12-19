import { expect, type Locator, type Page } from '@playwright/test';
import { loginLocalViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export class BackofficeOperationsDriver extends BackofficeDriver {
  private readonly operationsPage: Page;

  public constructor(page: Page) {
    super(page);
    this.operationsPage = page;
  }

  public async openBanners(): Promise<void> {
    await this.open('/backoffice/operations/banners');
  }

  public async signInAs(
    email: string,
    password: string,
    targetPath = '/backoffice/operations/banners',
  ): Promise<string> {
    const auth = await loginLocalViaApi(email, password);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(targetPath);
    return auth.token;
  }

  public async loginToBanners(email: string, password: string): Promise<string> {
    const token = await this.signInAs(email, password);
    await expect(this.heading('Banners', { level: 1 })).toBeVisible();
    return token;
  }

  public row(name: string): Locator {
    return this.operationsPage.getByRole('row').filter({ hasText: name });
  }

  public async openCreateDialog(): Promise<void> {
    await this.button('New banner').click();
    await expect(this.dialog()).toBeVisible();
  }

  public searchParam(name: string): string | null {
    return new URL(this.operationsPage.url()).searchParams.get(name);
  }

  public activeFilter(): Locator {
    return this.operationsPage.getByRole('combobox', { name: 'Active', exact: true });
  }

  public expiredFilter(): Locator {
    return this.operationsPage.getByRole('combobox', { name: 'Expired', exact: true });
  }

  public orderFilter(): Locator {
    return this.operationsPage.getByRole('combobox', { name: 'Order', exact: true });
  }

  public async selectOption(combobox: Locator, optionLabel: string): Promise<void> {
    await combobox.click();
    await this.operationsPage.getByRole('option', { name: optionLabel, exact: true }).click();
  }
}
