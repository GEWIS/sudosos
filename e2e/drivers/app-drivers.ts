import type { Page } from '@playwright/test';
import { saveProof } from '../fixtures/proof';
import { getVerifyEnv } from '../fixtures/scenario';

export class AppShellDriver {
  private readonly page: Page;

  public constructor(page: Page) {
    this.page = page;
  }

  public async openWallet(): Promise<void> {
    await this.page.goto(getVerifyEnv().walletUrl);
  }

  public async openPos(): Promise<void> {
    await this.page.goto(getVerifyEnv().posUrl);
  }

  public async openBackoffice(): Promise<void> {
    await this.page.goto(getVerifyEnv().backofficeUrl);
  }

  public heading(name: string) {
    return this.page.getByRole('heading', { name });
  }

  public async saveProofScreenshot(filename: string): Promise<string> {
    return saveProof(this.page, filename, { fullPage: true, expandViewport: true });
  }
}
