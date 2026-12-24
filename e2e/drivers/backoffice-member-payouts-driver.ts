import type { Download, Locator, Page, Request } from '@playwright/test';
import { loginMockViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export interface PayoutApiRequest {
  method: string;
  path: string;
  searchParams: URLSearchParams;
}

export interface PayoutApiRecorder {
  requests: PayoutApiRequest[];
  stop: () => void;
}

export function payoutRef(id: number): string {
  return `SDS-PR-${String(id).padStart(4, '0')}`;
}

export class BackofficeMemberPayoutsDriver extends BackofficeDriver {
  private readonly payoutsPage: Page;

  public constructor(page: Page) {
    super(page);
    this.payoutsPage = page;
  }

  public async signInMock(userId: number, targetPath = '/backoffice/member-payouts'): Promise<string> {
    const auth = await loginMockViaApi(userId);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(targetPath);
    return auth.token;
  }

  public async openDirectory(search = ''): Promise<void> {
    await this.open(`/backoffice/member-payouts${search}`);
  }

  public async openDetail(id: number): Promise<void> {
    await this.open(`/backoffice/member-payouts/${id}`);
  }

  public async reload(): Promise<void> {
    await this.payoutsPage.reload();
  }

  public async goBack(): Promise<void> {
    await this.payoutsPage.goBack();
  }

  public searchParams(): URLSearchParams {
    return new URL(this.payoutsPage.url()).searchParams;
  }

  public statusChip(label: 'Pending' | 'Approved' | 'Denied' | 'Cancelled'): Locator {
    return this.payoutsPage
      .getByRole('group', { name: 'Status' })
      .getByRole('button', { name: label, exact: true });
  }

  public requesterFilter(): Locator {
    return this.payoutsPage.getByRole('combobox', { name: 'Requester', exact: true });
  }

  public approverFilter(): Locator {
    return this.payoutsPage.getByRole('combobox', { name: 'Approver', exact: true });
  }

  public fromInput(): Locator {
    return this.field('Created from');
  }

  public tillInput(): Locator {
    return this.field('Created till');
  }

  public clearFiltersButton(): Locator {
    return this.payoutsPage.getByRole('button', { name: 'Clear filters', exact: true });
  }

  public payoutLink(id: number): Locator {
    return this.payoutsPage.getByRole('link', { name: payoutRef(id), exact: true });
  }

  public newPayoutButton(): Locator {
    return this.payoutsPage.getByRole('button', { name: 'New payout request', exact: true });
  }

  public approveButton(): Locator {
    return this.payoutsPage.getByRole('button', { name: 'Approve payout', exact: true });
  }

  public confirmApprovalButton(): Locator {
    return this.payoutsPage.getByRole('button', { name: 'Confirm approval', exact: true });
  }

  public denyButton(): Locator {
    return this.payoutsPage.getByRole('button', { name: 'Deny payout', exact: true });
  }

  public cancelButton(): Locator {
    return this.payoutsPage.getByRole('button', { name: 'Cancel request', exact: true });
  }

  public downloadPdfButton(): Locator {
    return this.payoutsPage.getByRole('button', { name: 'Download PDF', exact: true });
  }

  public async capturePdfDownload(): Promise<Download> {
    const [download] = await Promise.all([
      this.payoutsPage.waitForEvent('download'),
      this.downloadPdfButton().click(),
    ]);
    return download;
  }

  public recordApiRequests(): PayoutApiRecorder {
    const requests: PayoutApiRequest[] = [];
    const onRequest = (request: Request) => {
      const url = new URL(request.url());
      if (url.pathname.includes('/v1/')) {
        requests.push({
          method: request.method(),
          path: url.pathname.slice(url.pathname.indexOf('/v1/') + 3),
          searchParams: url.searchParams,
        });
      }
    };
    this.payoutsPage.on('request', onRequest);
    return {
      requests,
      stop: () => this.payoutsPage.off('request', onRequest),
    };
  }
}
