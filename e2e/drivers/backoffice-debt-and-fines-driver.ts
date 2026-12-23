import { expect, type Download, type Locator, type Page, type Request } from '@playwright/test';
import { loginMockViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export type DebtTabName = 'Fines' | 'Write-offs' | 'Administrative costs';

export interface DebtApiRequest {
  method: string;
  path: string;
  searchParams: URLSearchParams;
  body: unknown;
}

export class BackofficeDebtAndFinesDriver extends BackofficeDriver {
  private readonly debtPage: Page;

  public constructor(page: Page) {
    super(page);
    this.debtPage = page;
  }

  public async signInMock(userId: number, path = '/backoffice/debt-and-fines'): Promise<string> {
    const auth = await loginMockViaApi(userId);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(path);
    return auth.token;
  }

  public async openTab(tab: string, search = ''): Promise<void> {
    await this.open(`/backoffice/debt-and-fines?tab=${tab}${search}`);
  }

  public tab(name: DebtTabName): Locator {
    return this.debtPage.getByRole('tab', { name, exact: true });
  }

  public tabs(): Locator {
    return this.debtPage.getByRole('tab');
  }

  public card(testId: string): Locator {
    return this.debtPage.getByTestId(testId);
  }

  public row(testId: string, text: string | RegExp): Locator {
    return this.card(testId).getByRole('row').filter({ hasText: text });
  }

  public searchParams(): URLSearchParams {
    return new URL(this.debtPage.url()).searchParams;
  }

  public confirm(dialogTitle: string | RegExp, action: string): Promise<void> {
    return this.dialog(dialogTitle).getByRole('button', { name: action, exact: true }).click();
  }

  public async openReview(): Promise<void> {
    await this.button('Continue').click();
    await expect(this.card('fine-round-fined-loading')).toHaveCount(0);
    await expect(this.card('fine-round-fined')).toBeVisible();
    await expect(this.card('fine-round-warned-loading')).toHaveCount(0);
  }

  public async keepOnly(testId: string, namePrefix: string): Promise<void> {
    const boxes = this.card(testId).getByRole('row').getByRole('checkbox');
    const count = await boxes.count();
    for (let index = 0; index < count; index += 1) {
      const box = boxes.nth(index);
      const label = (await box.getAttribute('aria-label')) ?? '';
      if (/^(?:Fine|Warn|Select) everyone/.test(label) || label.includes(namePrefix)) continue;
      await box.uncheck();
    }
  }

  public async capture(button: Locator): Promise<Download> {
    const [download] = await Promise.all([this.debtPage.waitForEvent('download'), button.click()]);
    return download;
  }

  public recordRequests(): DebtApiRequest[] {
    const requests: DebtApiRequest[] = [];
    this.debtPage.on('request', (request: Request) => {
      const url = new URL(request.url());
      const start = url.pathname.indexOf('/v1/');
      if (start === -1) return;
      requests.push({
        method: request.method(),
        path: url.pathname.slice(start + 3),
        searchParams: url.searchParams,
        body: request.postData() ? request.postDataJSON() : undefined,
      });
    });
    return requests;
  }
}
