import type { Download, Locator, Page, Request } from '@playwright/test';
import { loginMockViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export interface SettlementApiRequest {
  method: string;
  path: string;
  searchParams: URLSearchParams;
}

export interface SettlementApiRecorder {
  requests: SettlementApiRequest[];
  stop: () => void;
}

export function settlementRef(id: number): string {
  return `SDS-SP-${String(id).padStart(4, '0')}`;
}

export class BackofficeSellerSettlementsDriver extends BackofficeDriver {
  private readonly settlementsPage: Page;

  public constructor(page: Page) {
    super(page);
    this.settlementsPage = page;
  }

  public async signInMock(
    userId: number,
    targetPath = '/backoffice/seller-settlements',
  ): Promise<string> {
    const auth = await loginMockViaApi(userId);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(targetPath);
    return auth.token;
  }

  public async openDirectory(search = ''): Promise<void> {
    await this.open(`/backoffice/seller-settlements${search}`);
  }

  public async openCreate(search = ''): Promise<void> {
    await this.open(`/backoffice/seller-settlements/new${search}`);
  }

  public async openDetail(id: number): Promise<void> {
    await this.open(`/backoffice/seller-settlements/${id}`);
  }

  public async reload(): Promise<void> {
    await this.settlementsPage.reload();
  }

  public searchParams(): URLSearchParams {
    return new URL(this.settlementsPage.url()).searchParams;
  }

  public organFilter(): Locator {
    return this.settlementsPage.getByRole('combobox', { name: 'Organ', exact: true });
  }

  public referenceInput(): Locator {
    return this.field('Reference');
  }

  public statusFilter(): Locator {
    return this.settlementsPage.getByRole('combobox', { name: 'Status', exact: true });
  }

  public async selectStatus(label: 'All statuses' | 'Settled' | 'Reversed'): Promise<void> {
    await this.statusFilter().click();
    await this.settlementsPage.getByRole('option', { name: label, exact: true }).click();
  }

  public fromInput(): Locator {
    return this.field('Period from');
  }

  public tillInput(): Locator {
    return this.field('Period till');
  }

  public clearFiltersButton(): Locator {
    return this.settlementsPage.getByRole('button', { name: 'Clear filters', exact: true });
  }

  public newSettlementButton(): Locator {
    return this.settlementsPage.getByRole('button', { name: 'New settlement', exact: true });
  }

  public settlementLink(id: number): Locator {
    return this.settlementsPage.getByRole('link', { name: settlementRef(id), exact: true });
  }

  public tab(name: string): Locator {
    return this.settlementsPage.getByRole('tab', { name });
  }

  public downloadPdfButton(): Locator {
    return this.settlementsPage.getByRole('button', { name: 'Download PDF', exact: true });
  }

  public reconcileBannerButton(): Locator {
    return this.settlementsPage.getByRole('button', { name: 'Reconcile to live total', exact: true });
  }

  public reverseButton(): Locator {
    return this.settlementsPage.getByRole('button', { name: 'Reverse settlement', exact: true });
  }

  public confirmReconcileButton(): Locator {
    return this.settlementsPage.getByRole('button', { name: 'Confirm reconciliation', exact: true });
  }

  public confirmReverseButton(): Locator {
    return this.settlementsPage.getByRole('button', { name: 'Confirm reversal', exact: true });
  }

  public async pickOrgan(query: string, optionName: string): Promise<void> {
    const combo = this.organFilter();
    await combo.click();
    await combo.fill(query);
    await this.settlementsPage.getByRole('option', { name: optionName }).first().click();
  }

  public async waitForDownload(action: () => Promise<void>): Promise<Download> {
    const downloadPromise = this.settlementsPage.waitForEvent('download');
    await action();
    return downloadPromise;
  }

  public recordDetailedRequests(): SettlementApiRecorder {
    const requests: SettlementApiRequest[] = [];
    const onRequest = (req: Request) => {
      const parsed = new URL(req.url());
      if (!parsed.pathname.includes('/v1/')) return;
      requests.push({
        method: req.method(),
        path: parsed.pathname,
        searchParams: parsed.searchParams,
      });
    };
    this.settlementsPage.on('request', onRequest);
    return {
      requests,
      stop: () => {
        this.settlementsPage.off('request', onRequest);
      },
    };
  }
}
