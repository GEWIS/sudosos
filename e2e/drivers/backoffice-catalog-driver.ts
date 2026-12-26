import { expect, type Locator, type Page, type Request, type Response } from '@playwright/test';
import { loginLocalViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export type CatalogTabLabel = 'Products' | 'Containers' | 'Categories';

export interface CatalogApiRequest {
  method: string;
  path: string;
  searchParams: URLSearchParams;
  body: unknown;
}

export interface CatalogApiResponse {
  method: string;
  path: string;
  searchParams: URLSearchParams;
  status: number;
}

export interface CatalogApiRecorder {
  requests: CatalogApiRequest[];
  responses: CatalogApiResponse[];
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

export class BackofficeCatalogDriver extends BackofficeDriver {
  private readonly catalogPage: Page;

  public constructor(page: Page) {
    super(page);
    this.catalogPage = page;
  }

  public async openCatalog(search = ''): Promise<void> {
    await this.open(`/backoffice/catalog${search}`);
  }

  public async openProduct(productId: number): Promise<void> {
    await this.open(`/backoffice/catalog/products/${productId}`);
  }

  public async openContainer(containerId: number): Promise<void> {
    await this.open(`/backoffice/catalog/containers/${containerId}`);
  }

  public async signInAs(
    email: string,
    password: string,
    targetPath = '/backoffice/catalog',
  ): Promise<string> {
    const auth = await loginLocalViaApi(email, password);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(targetPath);
    return auth.token;
  }

  public searchParam(name: string): string | null {
    return new URL(this.catalogPage.url()).searchParams.get(name);
  }

  public async reload(): Promise<void> {
    await this.catalogPage.reload();
  }

  public tab(label: CatalogTabLabel): Locator {
    return this.catalogPage.getByRole('tab', { name: label, exact: true });
  }

  public async selectTab(label: CatalogTabLabel): Promise<void> {
    await this.tab(label).click();
  }

  public override dialog(): Locator {
    return this.catalogPage.getByRole('dialog');
  }

  public confirmDialog(): Locator {
    return this.catalogPage.getByRole('dialog').last();
  }

  public tableRow(name: string | RegExp): Locator {
    return this.catalogPage.getByRole('row').filter({ hasText: name });
  }

  public itemLink(name: string): Locator {
    return this.catalogPage.getByRole('link', { name, exact: true });
  }

  public combobox(label: string, container?: Locator): Locator {
    return (container ?? this.catalogPage).getByRole('combobox', { name: label, exact: true });
  }

  public async selectOption(combobox: Locator, optionLabel: string | RegExp): Promise<void> {
    await combobox.click();
    const listbox = this.catalogPage.getByRole('listbox');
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
    const listbox = this.catalogPage.getByRole('listbox');
    await expect(listbox).toBeVisible();
    const labels = await listbox.getByRole('option').allInnerTexts();
    await this.catalogPage.keyboard.press('Escape');
    await expect(listbox).toBeHidden();
    return labels;
  }

  public recordCatalogApiTraffic(): CatalogApiRecorder {
    const requests: CatalogApiRequest[] = [];
    const responses: CatalogApiResponse[] = [];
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
        searchParams: new URLSearchParams(url.searchParams),
        status: response.status(),
      });
    };
    this.catalogPage.on('request', onRequest);
    this.catalogPage.on('response', onResponse);
    return {
      requests,
      responses,
      stop: () => {
        this.catalogPage.off('request', onRequest);
        this.catalogPage.off('response', onResponse);
      },
    };
  }

  public waitForApiResponse(
    method: string,
    path: string,
    matchQuery?: (params: URLSearchParams) => boolean,
  ): Promise<Response> {
    return this.catalogPage.waitForResponse((response) => {
      if (response.request().method() !== method) return false;
      const url = new URL(response.url());
      if (url.pathname !== `/api/v1${path}`) return false;
      return matchQuery ? matchQuery(url.searchParams) : true;
    });
  }
}
