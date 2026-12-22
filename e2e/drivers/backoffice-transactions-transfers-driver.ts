import { expect, type Locator, type Page, type Request, type Response } from '@playwright/test';
import { loginLocalViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export type TransactionsTransfersTabLabel = 'Transactions' | 'Transfers';

export interface TransactionsTransfersApiRequest {
  method: string;
  path: string;
  searchParams: URLSearchParams;
  body: unknown;
  status?: number;
}

export interface TransactionsTransfersApiRecorder {
  requests: TransactionsTransfersApiRequest[];
  responses: Array<{ method: string; path: string; status: number; searchParams: URLSearchParams }>;
  stop: () => void;
}

function parseJsonBody(request: Request): unknown {
  const raw = request.postData();
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

export class BackofficeTransactionsTransfersDriver extends BackofficeDriver {
  private readonly driverPage: Page;

  public constructor(page: Page) {
    super(page);
    this.driverPage = page;
  }

  public async openWorkspace(search = ''): Promise<void> {
    await this.open(`/backoffice/transactions-transfers${search}`);
  }

  public async openTransaction(id: number): Promise<void> {
    await this.open(`/backoffice/transactions-transfers/transactions/${id}`);
  }

  public async openTransfer(id: number): Promise<void> {
    await this.open(`/backoffice/transactions-transfers/transfers/${id}`);
  }

  public async signInAs(
    email: string,
    password: string,
    targetPath = '/backoffice/transactions-transfers',
  ): Promise<string> {
    const auth = await loginLocalViaApi(email, password);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(targetPath);
    return auth.token;
  }

  public async openWithToken(token: string, targetPath: string): Promise<void> {
    await this.open('/backoffice/login');
    await this.storeToken(token);
    await this.open(targetPath);
  }

  public searchParam(name: string): string | null {
    return new URL(this.driverPage.url()).searchParams.get(name);
  }

  public async reload(): Promise<void> {
    await this.driverPage.reload();
  }

  public async goBack(): Promise<void> {
    await this.driverPage.goBack();
  }

  public tab(label: TransactionsTransfersTabLabel): Locator {
    return this.driverPage.getByRole('tab', { name: label, exact: true });
  }

  public async selectTab(label: TransactionsTransfersTabLabel): Promise<void> {
    await this.tab(label).click();
  }

  public combobox(label: string, container?: Locator): Locator {
    return (container ?? this.driverPage).getByRole('combobox', { name: label, exact: true });
  }

  public async selectOption(combobox: Locator, optionLabel: string | RegExp): Promise<void> {
    await combobox.click();
    const listbox = this.driverPage.getByRole('listbox');
    await expect(listbox).toBeVisible();
    await listbox
      .getByRole('option', {
        name: optionLabel,
        exact: typeof optionLabel === 'string',
      })
      .click();
  }

  public async openSelectOptions(combobox: Locator): Promise<string[]> {
    await combobox.click();
    const listbox = this.driverPage.getByRole('listbox');
    await expect(listbox).toBeVisible();
    const labels = await listbox.getByRole('option').allInnerTexts();
    await this.driverPage.keyboard.press('Escape');
    await expect(listbox).toBeHidden();
    return labels;
  }

  public clearFiltersButton(): Locator {
    return this.button('Clear filters');
  }

  public newTransferButton(): Locator {
    return this.button('New transfer');
  }

  public mainTable(): Locator {
    return this.main().getByRole('table');
  }

  public tableRow(text: string | RegExp): Locator {
    return this.mainTable().getByRole('row').filter({ hasText: text });
  }

  public transactionLink(id: number): Locator {
    return this.mainTable().getByRole('link', { name: `#${id}`, exact: true });
  }

  public transferLink(id: number): Locator {
    return this.mainTable().getByRole('link', { name: `#${id}`, exact: true });
  }

  public categoryChip(label: string | RegExp): Locator {
    return this.driverPage.getByTestId('transfers-category-filter').getByRole('button').filter({ hasText: label });
  }

  public summaryLine(): Locator {
    return this.driverPage.getByTestId('transfers-summary-line');
  }

  public sellerCard(containerName: string | RegExp): Locator {
    return this.driverPage.locator('[data-testid^="seller-card-"]').filter({ hasText: containerName });
  }

  public correctionDialog(): Locator {
    return this.dialog(/Correct transaction/);
  }

  public deleteTransactionDialog(): Locator {
    return this.dialog(/Delete transaction/);
  }

  public newTransferDialog(): Locator {
    return this.dialog('New transfer');
  }

  public deleteTransferDialog(): Locator {
    return this.dialog(/Delete transfer/);
  }

  public dialogButton(dialog: Locator, name: string | RegExp): Locator {
    return dialog.getByRole('button', { name, exact: typeof name === 'string' });
  }

  public correctionDecrease(product: string): Locator {
    return this.correctionDialog().getByRole('button', {
      name: `Decrease quantity of ${product}`,
      exact: true,
    });
  }

  public correctionIncrease(product: string): Locator {
    return this.correctionDialog().getByRole('button', {
      name: `Increase quantity of ${product}`,
      exact: true,
    });
  }

  public correctionRemove(product: string): Locator {
    return this.correctionDialog().getByRole('button', {
      name: `Remove ${product}`,
      exact: true,
    });
  }

  public fromDateField(): Locator {
    return this.field('From');
  }

  public untilDateField(): Locator {
    return this.field('Until');
  }

  public openDateRangeButton(): Locator {
    return this.driverPage.getByRole('button', { name: 'Open date picker', exact: true });
  }

  public async selectDateRange(startIso: string, endIso: string): Promise<void> {
    await this.openDateRangeButton().click();
    const dialog = this.dialog('Select period');
    await expect(dialog).toBeVisible();

    const goToMonth = async (iso: string) => {
      const [targetYear, targetMonth] = iso.split('-').map(Number) as [number, number];
      for (let attempt = 0; attempt < 48; attempt += 1) {
        const monthKey = await dialog.getByTestId('date-range-month').getAttribute('data-month');
        if (!monthKey) throw new Error('Date range picker has no visible month');
        const [year, month] = monthKey.split('-').map(Number) as [number, number];
        const delta = (targetYear - year) * 12 + (targetMonth - month);
        if (delta === 0) return;
        await dialog.getByRole('button', { name: delta < 0 ? 'Previous month' : 'Next month', exact: true }).click();
      }
      throw new Error(`Could not navigate date range picker to ${iso}`);
    };

    await goToMonth(startIso);
    await dialog.locator(`[data-date="${startIso}"]`).click();
    await goToMonth(endIso);
    await dialog.locator(`[data-date="${endIso}"]`).click();
    await expect(dialog).toBeHidden();
  }

  public transferCheckbox(id: number): Locator {
    return this.mainTable().getByRole('checkbox', { name: `Select transfer #${id}`, exact: true });
  }

  public selectAllTransfersCheckbox(): Locator {
    return this.mainTable().getByRole('checkbox', { name: 'Select all transfers on this page', exact: true });
  }

  public clearSelectionButton(): Locator {
    return this.button('Clear selection');
  }

  public recordDetailedApiTraffic(): TransactionsTransfersApiRecorder {
    const requests: TransactionsTransfersApiRequest[] = [];
    const responses: TransactionsTransfersApiRecorder['responses'] = [];
    const onRequest = (request: Request) => {
      const url = new URL(request.url());
      if (!url.pathname.startsWith('/api/v1/')) return;
      requests.push({
        method: request.method(),
        path: url.pathname.replace(/^\/api\/v1/, ''),
        searchParams: new URLSearchParams(url.searchParams),
        body: parseJsonBody(request),
      });
    };
    const onResponse = (response: Response) => {
      const url = new URL(response.url());
      if (!url.pathname.startsWith('/api/v1/')) return;
      responses.push({
        method: response.request().method(),
        path: url.pathname.replace(/^\/api\/v1/, ''),
        status: response.status(),
        searchParams: new URLSearchParams(url.searchParams),
      });
    };
    this.driverPage.on('request', onRequest);
    this.driverPage.on('response', onResponse);
    return {
      requests,
      responses,
      stop: () => {
        this.driverPage.off('request', onRequest);
        this.driverPage.off('response', onResponse);
      },
    };
  }

  public waitForApiResponse(
    method: string,
    path: string | RegExp,
    matchQuery?: (params: URLSearchParams) => boolean,
  ): Promise<Response> {
    return this.driverPage.waitForResponse((response) => {
      if (response.request().method() !== method) return false;
      const url = new URL(response.url());
      const actualPath = url.pathname.replace('/api/v1', '');
      if (typeof path === 'string' ? actualPath !== path : !path.test(actualPath)) return false;
      return matchQuery ? matchQuery(url.searchParams) : true;
    });
  }
}
