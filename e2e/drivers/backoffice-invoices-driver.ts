import { expect, type Download, type Locator, type Page, type Request, type Response } from '@playwright/test';
import { loginLocalViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export interface InvoiceApiRequest {
  method: string;
  path: string;
  searchParams: URLSearchParams;
  body: unknown;
}

export interface InvoiceApiResponse {
  method: string;
  path: string;
  searchParams: URLSearchParams;
  status: number;
}

export interface InvoiceApiRecorder {
  requests: InvoiceApiRequest[];
  responses: InvoiceApiResponse[];
  stop: () => void;
}

export interface BillingAddressInput {
  reference?: string;
  date?: string;
  description?: string;
  addressee?: string;
  attention?: string;
  street?: string;
  postalCode?: string;
  city?: string;
  country?: string;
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

export function moneyPattern(cents: number): RegExp {
  const negative = cents < 0;
  const formatted = (Math.abs(cents) / 100).toFixed(2).replace('.', '[.,]');
  if (negative) {
    return new RegExp(`(?:-|\u2212)\\s*\u20AC\\s*${formatted}|\u20AC\\s*(?:-|\u2212)${formatted}`);
  }
  return new RegExp(`\u20AC\\s*${formatted}`);
}

export class BackofficeInvoicesDriver extends BackofficeDriver {
  private readonly invoicesPage: Page;

  public constructor(page: Page) {
    super(page);
    this.invoicesPage = page;
  }

  public async signInAs(
    email: string,
    password: string,
    targetPath = '/backoffice/invoices',
  ): Promise<string> {
    const auth = await loginLocalViaApi(email, password);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(targetPath);
    return auth.token;
  }

  public async openDirectory(search = ''): Promise<void> {
    await this.open(`/backoffice/invoices${search}`);
  }

  public async openCreate(): Promise<void> {
    await this.open('/backoffice/invoices/new');
  }

  public async openDetail(invoiceId: number, search = ''): Promise<void> {
    await this.open(`/backoffice/invoices/${invoiceId}${search}`);
  }

  public async openUserInvoicing(userId: number): Promise<void> {
    await this.open(`/backoffice/users/${userId}?tab=invoicing`);
  }

  public searchParam(name: string): string | null {
    return new URL(this.invoicesPage.url()).searchParams.get(name);
  }

  public async reload(): Promise<void> {
    await this.invoicesPage.reload();
  }

  public searchInput(): Locator {
    return this.field('Search');
  }

  public stateFilter(): Locator {
    return this.invoicesPage.getByRole('combobox', { name: 'State', exact: true });
  }

  public recipientCombobox(label = 'Recipient'): Locator {
    return this.invoicesPage.getByRole('combobox', { name: label, exact: true });
  }

  public fromInput(): Locator {
    return this.field('From');
  }

  public tillInput(): Locator {
    return this.field('Till');
  }

  public clearFiltersButton(): Locator {
    return this.button('Clear filters');
  }

  public newInvoiceButton(): Locator {
    return this.button('New invoice');
  }

  public directoryCard(): Locator {
    return this.invoicesPage.getByTestId('invoices-directory-card');
  }

  public directoryTabs(): Locator {
    return this.invoicesPage.getByTestId('invoices-directory-tabs');
  }

  public toInvoiceTab(label = 'To invoice'): Locator {
    return this.invoicesPage.getByRole('tab', { name: new RegExp(`^${label}(?:\\s+\\d+)?$`) });
  }

  public toInvoiceCard(): Locator {
    return this.invoicesPage.getByTestId('to-invoice-card');
  }

  public toInvoiceRow(text: string | RegExp): Locator {
    return this.toInvoiceCard().getByRole('table').getByRole('row').filter({ hasText: text });
  }

  public overdueBadge(row: Locator): Locator {
    return row.getByTestId('invoice-overdue-badge');
  }

  public detailOverdueBadge(): Locator {
    return this.summaryCard().getByTestId('invoice-overdue');
  }

  public datePresets(): Locator {
    return this.invoicesPage.getByTestId('date-presets');
  }

  public datePresetButton(label: string): Locator {
    return this.datePresets().getByRole('button', { name: label, exact: true });
  }

  public purchaseHeatmap(): Locator {
    return this.invoicesPage.getByTestId('purchase-heatmap');
  }

  public heatmapBucket(bucketKey: string): Locator {
    return this.purchaseHeatmap().locator(`button[data-bucket-key="${bucketKey}"]`);
  }

  public matchedSpan(): Locator {
    return this.eligibleCard().getByTestId('matched-span');
  }

  public eligibleSummary(): Locator {
    return this.eligibleCard().getByTestId('eligible-summary');
  }

  public itemsSummary(): Locator {
    return this.eligibleCard().getByTestId('items-summary');
  }

  public aggregatedLinesPreview(): Locator {
    return this.eligibleCard().getByTestId('aggregated-lines-preview');
  }

  public aggregatedLineButton(name: string | RegExp): Locator {
    return this.aggregatedLinesPreview().getByRole('button', { name });
  }

  public datesAndPurchasesPanel(): Locator {
    return this.eligibleCard().getByTestId('dates-and-purchases-panel');
  }

  public itemFilterBar(): Locator {
    return this.eligibleCard().getByTestId('item-filter-bar');
  }

  public itemsToggleButton(): Locator {
    return this.eligibleCard().getByRole('button', {
      name: /^(?:Items \(\d+\)|Producten \(\d+\))$/,
    });
  }

  public detailsToggleButton(): Locator {
    return this.eligibleCard().getByRole('button', {
      name: /^(?:Dates & purchases \(\d+\)|Datums en aankopen \(\d+\))$/,
    });
  }

  public backToTodoLink(label = 'Back to To invoice'): Locator {
    return this.invoicesPage.getByRole('link', { name: label, exact: true });
  }

  public directoryTable(): Locator {
    return this.directoryCard().getByRole('table');
  }

  public directoryRow(text: string | RegExp): Locator {
    return this.directoryTable().getByRole('row').filter({ hasText: text });
  }

  public invoiceLink(reference: string): Locator {
    return this.directoryTable().getByRole('link', { name: reference, exact: true });
  }

  public pagination(): Locator {
    return this.invoicesPage.getByTestId('invoices-pagination');
  }

  public driftBanner(): Locator {
    return this.invoicesPage.getByTestId('invoices-drift');
  }

  public detailDriftAlert(): Locator {
    return this.invoicesPage.getByTestId('invoice-drift');
  }

  public eligibleCard(): Locator {
    return this.invoicesPage.getByTestId('eligible-card');
  }

  public billingCard(): Locator {
    return this.invoicesPage.getByTestId('billing-card');
  }

  public totalsCard(): Locator {
    return this.invoicesPage.getByTestId('invoice-totals-card');
  }

  public formCard(): Locator {
    return this.invoicesPage.getByTestId('invoice-form-card');
  }

  public summaryCard(): Locator {
    return this.invoicesPage.getByTestId('invoice-summary-card');
  }

  public userInvoicingCard(): Locator {
    return this.invoicesPage.getByTestId('user-invoicing-card');
  }

  public purchaseCheckbox(transactionId: number): Locator {
    return this.eligibleCard().getByRole('checkbox', {
      name: `Select purchase #${transactionId}`,
      exact: true,
    });
  }

  public async selectStateOption(optionLabel: string): Promise<void> {
    await this.stateFilter().click();
    await this.invoicesPage.getByRole('option', { name: optionLabel, exact: true }).click();
  }

  public async pickRecipient(
    query: string,
    optionLabel: string | RegExp,
    comboboxLabel = 'Recipient',
  ): Promise<void> {
    const combobox = this.recipientCombobox(comboboxLabel);
    await combobox.click();
    await combobox.fill(query);
    const option = this.invoicesPage.getByRole('option', { name: optionLabel }).first();
    await expect(option).toBeVisible();
    await option.click();
  }

  public async fillBillingFields(input: BillingAddressInput): Promise<void> {
    if (input.reference !== undefined) await this.field('Reference').fill(input.reference);
    if (input.date !== undefined) await this.field('Invoice date').fill(input.date);
    if (input.description !== undefined) await this.field('Description').fill(input.description);
    if (input.addressee !== undefined) await this.field('Addressee').fill(input.addressee);
    if (input.attention !== undefined) {
      await this.field('Attention (optional)').fill(input.attention);
    }
    if (input.street !== undefined) await this.field('Street').fill(input.street);
    if (input.postalCode !== undefined) await this.field('Postal code').fill(input.postalCode);
    if (input.city !== undefined) await this.field('City').fill(input.city);
    if (input.country !== undefined) await this.field('Country').fill(input.country);
  }

  public async setCheckbox(control: Locator, checked: boolean): Promise<void> {
    const current = await control.getAttribute('aria-checked');
    if (current !== String(checked)) {
      await control.click();
    }
    await expect(control).toHaveAttribute('aria-checked', String(checked));
  }

  public tab(name: string): Locator {
    return this.invoicesPage.getByRole('tab', { name, exact: true });
  }

  public async openTab(name: string): Promise<void> {
    const target = this.tab(name);
    await target.click();
    await expect(target).toHaveAttribute('aria-selected', 'true');
  }

  public vatRow(container: Locator, rateLabel: string): Locator {
    return container.getByRole('table').getByRole('row').filter({
      has: this.invoicesPage.getByRole('rowheader', { name: rateLabel, exact: true }),
    });
  }

  public async triggerPdfDownload(
    buttonLabel: 'Download PDF' | 'Regenerate PDF',
    invoiceId: number,
    expectForce: boolean,
  ): Promise<{ response: Response; download: Download; body: Buffer }> {
    const responsePromise = this.waitForApiResponse(
      'GET',
      `/invoices/${invoiceId}/pdf/download`,
      (params) => (expectForce ? params.get('force') === 'true' : params.get('force') !== 'true'),
    );
    const downloadPromise = this.invoicesPage.waitForEvent('download');
    await this.button(buttonLabel).click();
    const [response, download] = await Promise.all([responsePromise, downloadPromise]);
    const body = await response.body();
    return { response, download, body };
  }

  public waitForApiResponse(
    method: string,
    path: string | RegExp,
    matchSearch?: (params: URLSearchParams) => boolean,
  ): Promise<Response> {
    return this.invoicesPage.waitForResponse((res) => {
      const url = new URL(res.url());
      const apiPath = url.pathname.replace('/api/v1', '');
      const matches = typeof path === 'string' ? apiPath === path : path.test(apiPath);
      if (!matches || res.request().method() !== method) return false;
      return matchSearch ? matchSearch(url.searchParams) : true;
    });
  }

  public recordDetailedApiTraffic(): InvoiceApiRecorder {
    const requests: InvoiceApiRequest[] = [];
    const responses: InvoiceApiResponse[] = [];
    const onRequest = (request: Request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/v1/')) {
        requests.push({
          method: request.method(),
          path: url.pathname.replace('/api/v1', ''),
          searchParams: new URLSearchParams(url.searchParams),
          body: parseJsonBody(request),
        });
      }
    };
    const onResponse = (response: Response) => {
      const url = new URL(response.url());
      if (url.pathname.startsWith('/api/v1/')) {
        responses.push({
          method: response.request().method(),
          path: url.pathname.replace('/api/v1', ''),
          searchParams: new URLSearchParams(url.searchParams),
          status: response.status(),
        });
      }
    };
    this.invoicesPage.on('request', onRequest);
    this.invoicesPage.on('response', onResponse);
    return {
      requests,
      responses,
      stop: () => {
        this.invoicesPage.off('request', onRequest);
        this.invoicesPage.off('response', onResponse);
      },
    };
  }
}
