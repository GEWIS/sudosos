import { expect, type Download, type Page } from '@playwright/test';
import { saveProof } from '../fixtures/proof';
import { runScenario } from '../fixtures/scenario';
import { ProfileDriver } from './profile-driver';

export interface WrappedSale {
  organ: string;
  buyer: string;
  seller?: string;
  at: string;
  items: { product: 'Beer' | 'Cola' | 'Crisps' | 'Toastie'; amount: number }[];
}

export interface StoredWrapped {
  ok: true;
  wrapped: { year: number; transactionCount: number; totalSpentCents: number; fineCount: number; organs: number }[];
  madeOnTheSpot: number;
}

interface WrappedProbe {
  shared: { keys: string[]; files: { name: string; type: string; size: number }[] }[];
  drawnTexts: string[];
}

declare global {
  interface Window {
    wrappedProbe?: WrappedProbe;
  }
}

export const ANNOUNCEMENT = 'Your Wrapped is here';

export class WrappedDriver extends ProfileDriver {
  constructor(tab: Page) {
    super(tab);
  }

  sell(sales: WrappedSale[]) {
    return runScenario<{ ok: true; transactionIds: number[] }>(['arrange-wrapped-sales', '--sales', JSON.stringify(sales)]);
  }

  nightlyRun(year?: number) {
    return runScenario<{ ok: true; count: number }>(['compute-wrapped', ...(year ? ['--year', String(year)] : [])]);
  }

  changeAccount(email: string, change: { active?: boolean; dataUse?: boolean }) {
    const args = ['wrapped-account', '--email', email];
    if (change.active !== undefined) args.push(change.active ? '--active' : '--no-active');
    if (change.dataUse !== undefined) args.push(change.dataUse ? '--data-use' : '--no-data-use');
    return runScenario<{ ok: true; active: boolean; extensiveDataProcessing: boolean }>(args);
  }

  dateFines(email: string, at: string) {
    return runScenario<{ ok: true; fines: number }>(['date-fines', '--email', email, '--at', at]);
  }

  stored(email: string) {
    return runScenario<StoredWrapped>(['inspect-wrapped', '--email', email]);
  }

  async openWrapped(search = '') {
    await this.open(`/wrapped${search}`);
  }

  announcement() {
    return this.tab.getByRole('region', { name: ANNOUNCEMENT });
  }

  async openMenu() {
    await expect(this.accountMenu().or(this.phoneMenu())).toBeVisible();
    await ((await this.accountMenu().isVisible()) ? this.accountMenu() : this.phoneMenu()).click();
    await expect(this.tab.getByRole('menu')).toBeVisible();
  }

  wrappedMenuItem() {
    return this.menuItem('Wrapped');
  }

  async openFromMenu(name = 'Wrapped') {
    await this.openMenu();
    await this.menuItem(name).click();
  }

  deck() {
    return this.tab.getByRole('group', { name: 'Your SudoSOS Wrapped' });
  }

  storyCard(label: string) {
    return this.deck().getByRole('region', { name: new RegExp(`^${label}, card \\d+ of \\d+$`) });
  }

  async next(label: string) {
    await this.button('Next').click();
    await expect(this.storyCard(label)).toBeVisible();
  }

  async pause() {
    await this.button('Pause').click();
    await expect(this.button('Resume')).toBeVisible();
  }

  async cardLabels() {
    const labels: string[] = [];
    await expect(this.storyCard('Welcome')).toBeVisible();
    const current = this.deck().locator('section:not([inert])');
    for (;;) {
      const [label = '', position = ''] = ((await current.getAttribute('aria-label')) ?? '').split(', card ');
      labels.push(label);
      const [index, total] = position.split(' of ');
      if (index === total) return labels;
      await this.button('Next').click();
      await expect(current).toHaveAttribute('aria-label', new RegExp(`card ${Number(index) + 1} of`));
    }
  }

  async probeSharing({ shareSheet }: { shareSheet: 'accepts' | 'closed' | 'missing' }) {
    await this.tab.addInitScript((mode) => {
      const probe: WrappedProbe = { shared: [], drawnTexts: [] };
      window.wrappedProbe = probe;
      const { fillText } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.fillText = function draw(text, x, y, maxWidth) {
        probe.drawnTexts.push(text);
        return maxWidth === undefined ? fillText.call(this, text, x, y) : fillText.call(this, text, x, y, maxWidth);
      };
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: mode === 'missing' ? undefined : () => true,
      });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data: ShareData) => {
          probe.shared.push({
            keys: Object.keys(data),
            files: (data.files ?? []).map(({ name, type, size }) => ({ name, type, size })),
          });
          if (mode === 'closed') throw new DOMException('Closed by the member', 'AbortError');
        },
      });
    }, shareSheet);
  }

  probe() {
    return this.tab.evaluate(() => window.wrappedProbe!);
  }

  async share() {
    const share = this.button('Share');
    await expect(share).toHaveAttribute('aria-disabled', 'false');
    await share.click();
  }

  async shareAsDownload(): Promise<Download> {
    const [download] = await Promise.all([this.tab.waitForEvent('download'), this.share()]);
    return download;
  }

  async useSize(size: 'phone' | 'laptop') {
    await this.tab.setViewportSize(size === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  }

  async swipe(from: number, to: number) {
    const { width, height } = this.tab.viewportSize()!;
    await this.tab.mouse.move(width * from, height * 0.2);
    await this.tab.mouse.down();
    await this.tab.mouse.move(width * to, height * 0.2, { steps: 6 });
    await this.tab.mouse.up();
  }

  async tapAt(ratio: number) {
    const { width, height } = this.tab.viewportSize()!;
    await this.tab.mouse.click(width * ratio, height * 0.2);
  }

  async proofWithoutMovingOn(name: string) {
    await this.tab.emulateMedia({ reducedMotion: 'reduce' });
    await saveProof(this.tab, name, { fullPage: false, maskSelectors: ['[data-proof-mask]'] });
    await this.tab.emulateMedia({ reducedMotion: 'no-preference' });
  }
}
