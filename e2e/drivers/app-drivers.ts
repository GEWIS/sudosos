import path from 'node:path';
import type { Page } from '@playwright/test';
import { getVerifyEnv } from '../fixtures/scenario';

export class AppShellDriver {
  private readonly page: Page;
  private readonly proofDir: string;

  public constructor(page: Page) {
    this.page = page;
    this.proofDir = getVerifyEnv().proofDir;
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
    const target = path.join(this.proofDir, 'screenshots', filename);
    await this.page.screenshot({ path: target, fullPage: true });
    return target;
  }
}
