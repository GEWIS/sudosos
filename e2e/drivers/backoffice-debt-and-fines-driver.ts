import { expect, type Download, type Locator, type Page, type Request } from '@playwright/test';
import { loginMockViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

const TAB_PATHS = {
  'Active debtors': 'debt-and-fines?tab=debtors',
  'Fine rounds': 'debt-and-fines?tab=rounds',
  'Fine reports': 'debt-and-fines?tab=reports',
  'Inactive debtors': 'write-offs?tab=inactive',
  'Past write-offs': 'write-offs?tab=history',
  'Handed out costs': 'administrative-costs?tab=handed-out',
  'Cost reports': 'administrative-costs?tab=reports',
} as const;
export type DebtTabName = keyof typeof TAB_PATHS;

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

  public async openTab(name: DebtTabName, search = ''): Promise<void> {
    await this.open(`/backoffice/${TAB_PATHS[name]}${search}`);
  }

  public async expectFitsWindow(testId: string): Promise<void> {
    await expect(this.card(`${testId}-pagination`)).toBeInViewport({ ratio: 1 });
    expect(
      await this.debtPage.evaluate(
        () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
      ),
    ).toBe(0);
  }

  public tab(name: string): Locator {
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
