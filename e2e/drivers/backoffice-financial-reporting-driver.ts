import { expect, type Locator, type Page, type Request } from '@playwright/test';
import { loginMockViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export type OverviewRowName =
  | 'stripe'
  | 'sellerPayouts'
  | 'invoices'
  | 'fines'
  | 'inactiveCosts'
  | 'writeOffs'
  | 'payoutRequests'
  | 'manual'
  | 'reversals';

export interface RecordedRequest {
  method: string;
  path: string;
  searchParams: URLSearchParams;
  body: unknown;
}

export class BackofficeFinancialReportingDriver extends BackofficeDriver {
  private readonly reportingPage: Page;

  public constructor(page: Page) {
    super(page);
    this.reportingPage = page;
  }

  public async signInMock(userId: number, path = '/backoffice/financial-reporting'): Promise<string> {
    const auth = await loginMockViaApi(userId);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(path);
    return auth.token;
  }

  public searchParams(): URLSearchParams {
    return new URL(this.reportingPage.url()).searchParams;
  }

  public async choose(label: string, option: string): Promise<void> {
    await this.reportingPage.getByRole('combobox', { name: label, exact: true }).click();
    await this.reportingPage.getByRole('option', { name: option, exact: true }).click();
  }

  public async openOctober(): Promise<void> {
    await this.choose('Fiscal year', '2024/2025');
    await this.choose('Month', 'October 2024');
    await this.expectExplained();
  }

  public async expectExplained(): Promise<void> {
    await expect(this.reportingPage.getByTestId('overview-status')).toHaveText(
      'The categories explain the change',
    );
  }

  public overview(): Locator {
    return this.reportingPage.getByTestId('overview-table');
  }

  public opening(): Locator {
    return this.reportingPage.getByTestId('overview-opening');
  }

  public closing(): Locator {
    return this.reportingPage.getByTestId('overview-closing');
  }

  public async expectRow(name: OverviewRowName | 'total', amounts: readonly string[]): Promise<void> {
    const testId = name === 'total' ? 'overview-total' : `overview-row-${name}`;
    await expect(this.reportingPage.getByTestId(testId).getByRole('cell')).toHaveText([...amounts]);
  }

  public detail(name: string): Locator {
    return this.overview()
      .getByRole('row')
      .filter({ has: this.reportingPage.getByRole('link', { name, exact: true }) });
  }

  public paymentList(legend: 'First payment' | 'Last payment'): Locator {
    return this.reportingPage.getByRole('group', { name: legend });
  }

  public stripeTotal(): Locator {
    return this.reportingPage.getByTestId('stripe-period-total');
  }

  public vatRow(name: string): Locator {
    return this.reportingPage
      .getByTestId('vat-groups-card')
      .getByRole('row')
      .filter({ has: this.reportingPage.getByText(name, { exact: true }) });
  }

  public backToOverview(): Locator {
    return this.reportingPage
      .getByRole('navigation', { name: 'Breadcrumb' })
      .getByRole('link', { name: 'Financial overview' });
  }

  public transfersSummary(): Locator {
    return this.reportingPage.getByTestId('transfers-summary-line');
  }

  public recordRequests(): RecordedRequest[] {
    const requests: RecordedRequest[] = [];
    this.reportingPage.on('request', (request: Request) => {
      const url = new URL(request.url());
      if (!url.pathname.startsWith('/api/v1/')) return;
      const raw = request.postData();
      requests.push({
        method: request.method(),
        path: url.pathname.replace('/api/v1', ''),
        searchParams: url.searchParams,
        body: raw ? (JSON.parse(raw) as unknown) : undefined,
      });
    });
    return requests;
  }
}
