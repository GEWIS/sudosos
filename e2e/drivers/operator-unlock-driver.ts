import { expect, type Locator, type Page } from '@playwright/test';
import { saveProof } from '../fixtures/proof';
import { TillDriver } from './till-pairing-drivers';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const KEY_ORDER = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'E', '0', 'back'] as const;

export class UnlockDriver extends TillDriver {
  private readonly unlockPage: Page;

  public constructor(page: Page) {
    super(page);
    this.unlockPage = page;
  }

  public key(label: string, scope?: Locator): Locator {
    const root = scope ?? this.unlockPage;
    return root.locator(`[data-key="${label}"]`);
  }

  public numberField(scope?: Locator): Locator {
    return (scope ?? this.unlockPage).getByTestId('number-field');
  }

  public pinField(scope?: Locator): Locator {
    return (scope ?? this.unlockPage).getByTestId('pin-field');
  }

  public numberValue(scope?: Locator): Locator {
    return (scope ?? this.unlockPage).getByTestId('number-value');
  }

  public dialog(): Locator {
    return this.unlockPage.getByRole('dialog');
  }

  public bannerStrip(): Locator {
    return this.unlockPage.getByTestId('banner-strip');
  }

  public async tap(keys: string, scope?: Locator): Promise<void> {
    for (const ch of keys) {
      if (ch === '>') {
        await this.pinField(scope).click();
      } else if (ch === '<') {
        await this.key('back', scope).click();
      } else {
        await this.key(ch, scope).click();
      }
    }
  }

  public async tapCard(code: string): Promise<void> {
    await this.unlockPage.keyboard.type(`nfc${code}`);
    await this.unlockPage.keyboard.press('Enter');
  }

  public async expectLocked(tillName?: string): Promise<void> {
    await expect(this.numberField()).toBeVisible();
    if (tillName !== undefined) {
      await expect(this.text(tillName)).toBeVisible();
    }
  }

  public async expectSignedIn(name: string): Promise<void> {
    await expect(this.unlockPage.getByTestId('buyer')).toHaveText(name.split(' ')[0] ?? name);
    await expect(this.unlockPage.getByRole('button', { name: 'Sign out' })).toBeVisible();
  }

  public async expectSignsOutIn(description: RegExp): Promise<void> {
    await expect(
      this.unlockPage.getByRole('button', { name: 'Sign out' }),
    ).toHaveAccessibleDescription(description);
  }

  public async expectStaffedOpen(tillName: string): Promise<void> {
    await expect(this.heading(tillName)).toBeVisible();
    await expect(this.heading('Recent sales')).toBeVisible();
    await expect(this.unlockPage.getByTestId('buyer')).toHaveText('No one');
  }

  public async openSettings(): Promise<void> {
    await this.unlockPage.getByRole('button', { name: 'Settings' }).click();
    await expect(this.dialog()).toBeVisible();
  }

  public async openLinkCard(): Promise<void> {
    await this.unlockPage.getByRole('button', { name: 'Link card' }).click();
    await expect(this.dialog()).toBeVisible();
  }

  public async keyBoxes(): Promise<Array<Box & { key: string }>> {
    const boxes: Array<Box & { key: string }> = [];
    for (const label of KEY_ORDER) {
      const box = await this.key(label).boundingBox();
      if (!box) throw new Error(`Missing bounding box for key ${label}`);
      boxes.push({ key: label, ...box });
    }
    return boxes;
  }

  public async storageSnapshot(): Promise<{
    local: Record<string, string>;
    session: Record<string, string>;
    href: string;
  }> {
    return this.unlockPage.evaluate(() => ({
      local: { ...localStorage },
      session: { ...sessionStorage },
      href: window.location.href,
    }));
  }

  public async setLanguage(lang: 'en' | 'nl'): Promise<void> {
    await this.unlockPage.addInitScript((value) => {
      document.cookie = `sudosos_locale=${value}; Path=/; SameSite=Lax`;
    }, lang);
  }

  public override async saveProof(name: string): Promise<void> {
    await saveProof(this.unlockPage, name, {
      fullPage: false,
      scale: 'css',
      maskTimestamps: true,
    });
  }
}
