import { expect, type Locator, type Page, type Request, type Response } from '@playwright/test';
import { loginMockViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export type PosTab = 'Overview' | 'Associates' | 'Transactions';

export interface PosApiCall {
  method: string;
  path: string;
  query: Record<string, string>;
  status: number;
  body: unknown;
}

function apiPath(url: URL): string | null {
  return url.pathname.startsWith('/api/v1/') ? url.pathname.slice('/api/v1'.length) : null;
}

function requestBody(request: Request): unknown {
  const raw = request.postData();
  return raw ? (JSON.parse(raw) as unknown) : undefined;
}

export class BackofficePointsOfSaleDriver extends BackofficeDriver {
  private readonly posPage: Page;

  public constructor(page: Page) {
    super(page);
    this.posPage = page;
  }

  public async signIn(userId: number, path = '/backoffice/points-of-sale'): Promise<void> {
    const { token } = await loginMockViaApi(userId);
    await this.open('/backoffice/login');
    await this.storeToken(token);
    await this.open(path);
  }

  public async openPos(posId: number): Promise<void> {
    await this.open(`/backoffice/points-of-sale/${posId}`);
  }

  public title(name: string): Locator {
    return this.heading(name, { level: 1 });
  }

  public row(name: string): Locator {
    return this.posPage.getByRole('row').filter({ hasText: name });
  }

  public tab(name: PosTab): Locator {
    return this.posPage.getByRole('tab', { name, exact: true });
  }

  public breadcrumb(): Locator {
    return this.posPage.getByRole('navigation', { name: 'Breadcrumb' });
  }

  public containers(): Locator {
    return this.posPage.getByTestId('pos-containers');
  }

  public containerToggle(name: string): Locator {
    return this.containers().getByRole('button', { name: new RegExp(`^${name} .*products?`) });
  }

  public async scrollToLink(link: Locator): Promise<number> {
    await link.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    return this.scrollTop();
  }

  public scrollTop(): Promise<number> {
    return this.main().evaluate((element) => element.scrollTop);
  }

  public async hoverUntilLoaded(link: Locator, path: string): Promise<void> {
    const loaded = this.posPage.waitForResponse(
      (response) => new URL(response.url()).pathname === `/api/v1${path}`,
    );
    await link.hover();
    await (await loaded).finished();
  }

  public async goBack(): Promise<void> {
    await this.posPage.goBack();
  }

  public settings(): Locator {
    return this.posPage.getByTestId('pos-settings');
  }

  public owner(): Locator {
    return this.posPage.getByTestId('pos-owner');
  }

  public cashiers(): Locator {
    return this.posPage.getByTestId('pos-cashiers');
  }

  public transactions(): Locator {
    return this.posPage.getByTestId('pos-transactions');
  }

  public receipt(): Locator {
    return this.posPage.getByRole('dialog', { name: /^Transaction #/ });
  }

  public checkbox(name: string): Locator {
    return this.posPage.getByRole('checkbox', { name, exact: true });
  }

  public async choose(label: string, option: string): Promise<void> {
    await this.posPage.getByRole('combobox', { name: label, exact: true }).click();
    await this.posPage.getByRole('option', { name: option, exact: true }).click();
    await expect(this.posPage.getByRole('listbox')).toHaveCount(0);
  }

  public recordCalls(): PosApiCall[] {
    const calls: PosApiCall[] = [];
    this.posPage.on('response', (response: Response) => {
      const url = new URL(response.url());
      const path = apiPath(url);
      if (path === null) return;
      const request = response.request();
      calls.push({
        method: request.method(),
        path,
        query: Object.fromEntries(url.searchParams),
        status: response.status(),
        body: requestBody(request),
      });
    });
    return calls;
  }
}
