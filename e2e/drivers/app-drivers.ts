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

  /**
   * Captures the whole page with the viewport grown to the page height, so sticky and fixed bars
   * (the top bar, the terms accept bar) sit at their own edges instead of mid-page.
   */
  public async saveProofScreenshot(filename: string): Promise<string> {
    const target = path.join(this.proofDir, 'screenshots', filename);
    const viewport = this.page.viewportSize();
    const height = await this.page.evaluate(() => document.documentElement.scrollHeight);
    if (viewport && height > viewport.height) {
      await this.page.setViewportSize({ width: viewport.width, height });
    }
    try {
      await this.page.screenshot({ path: target, fullPage: true });
    } finally {
      if (viewport) await this.page.setViewportSize(viewport);
    }
    return target;
  }
}
