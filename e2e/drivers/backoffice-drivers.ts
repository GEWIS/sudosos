import { expect, type Page } from '@playwright/test';
import { getVerifyEnv } from '../fixtures/scenario';

export class BackofficeDriver {
  private readonly page: Page;

  public constructor(page: Page) {
    this.page = page;
  }

  public async openBanners(): Promise<void> {
    await this.page.goto(`${getVerifyEnv().backofficeUrl}operations/banners`);
  }

  public async login(email: string, password: string): Promise<void> {
    const mail = this.page.getByLabel('Email', { exact: true });
    await expect(mail).toBeVisible();
    await mail.fill(email);
    await this.page.getByLabel('Password', { exact: true }).fill(password);
    await this.page.getByRole('button', { name: 'Sign in', exact: true }).click();
  }

  public async loginToBanners(email: string, password: string): Promise<void> {
    await this.openBanners();
    await this.login(email, password);
    await expect(this.page.getByRole('heading', { name: 'Banners', exact: true })).toBeVisible();
  }

  public row(name: string) {
    return this.page.getByRole('row').filter({ hasText: name });
  }

  public async openCreateDialog(): Promise<void> {
    await this.page.getByRole('button', { name: 'New banner' }).click();
    await expect(this.page.getByRole('dialog')).toBeVisible();
  }

  public dialog() {
    return this.page.getByRole('dialog');
  }

  public searchParam(name: string): string | null {
    return new URL(this.page.url()).searchParams.get(name);
  }
}
