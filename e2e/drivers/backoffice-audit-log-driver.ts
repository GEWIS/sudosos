import { expect, type Locator, type Page, type Request } from '@playwright/test';
import { loginMockViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export type AuditLogMenu = 'Kinds' | 'Actions';

export class BackofficeAuditLogDriver extends BackofficeDriver {
  private readonly driverPage: Page;

  public constructor(page: Page) {
    super(page);
    this.driverPage = page;
  }

  public async signInMock(userId: number, targetPath = '/backoffice/audit-log'): Promise<string> {
    const auth = await loginMockViaApi(userId);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(targetPath);
    return auth.token;
  }

  public searchParams(): Record<string, string> {
    return Object.fromEntries(new URL(this.driverPage.url()).searchParams);
  }

  public rows(): Locator {
    return this.driverPage.locator('[data-testid="audit-log-card"]:not([aria-busy="true"])').getByTestId('audit-log-row');
  }

  public row(text: string | RegExp): Locator {
    return this.rows().filter({ hasText: text });
  }

  public entryCount(count: number): Locator {
    return this.driverPage.getByTestId('audit-log-pagination').getByText(`(${count} entries)`);
  }

  public async openEntry(row: Locator): Promise<Locator> {
    const toggle = row.getByRole('button');
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const id = await toggle.getAttribute('aria-controls');
    if (!id) throw new Error('The open entry has no details');
    return this.driverPage.locator(`[id="${id}"]`);
  }

  public async selectPeriod(startIso: string, endIso: string): Promise<void> {
    await this.field('From').fill(startIso.split('-').reverse().join('/'));
    await expect.poll(() => this.searchParams().since).toBe(startIso);
    await this.field('Until').fill(endIso.split('-').reverse().join('/'));
    await expect.poll(() => this.searchParams().until).toBe(endIso);
  }

  public menuTrigger(menu: AuditLogMenu): Locator {
    return this.button(new RegExp(`^${menu}`));
  }

  public async chooseInMenu(menu: AuditLogMenu, labels: readonly string[]): Promise<void> {
    await this.menuTrigger(menu).click();
    for (const label of labels) {
      const command = this.menuItem(label);
      const option = this.driverPage.getByRole('menuitemcheckbox', { name: label, exact: true });
      await command.or(option).click();
    }
    await this.driverPage.keyboard.press('Escape');
    await expect(this.menu()).toBeHidden();
  }

  public changedBy(): Locator {
    return this.driverPage.getByRole('combobox', { name: 'Changed by', exact: true });
  }

  public async chooseChangedBy(option: 'Everyone' | 'People' | 'Automatic'): Promise<void> {
    await this.changedBy().click();
    await this.driverPage.getByRole('option', { name: option, exact: true }).click();
  }

  public personFilter(): Locator {
    return this.driverPage.getByRole('combobox', { name: 'Person', exact: true });
  }

  public async choosePerson(search: string, option: RegExp): Promise<void> {
    await this.personFilter().fill(search);
    await this.driverPage.getByRole('option', { name: option }).click();
  }

  public numberFilter(): Locator {
    return this.driverPage.getByRole('textbox', { name: 'Number', exact: true });
  }

  public recordQueries(path: string): { queries: URLSearchParams[]; stop: () => void } {
    const queries: URLSearchParams[] = [];
    const onRequest = (request: Request) => {
      const url = new URL(request.url());
      if (request.method() === 'GET' && url.pathname === `/api/v1${path}`) queries.push(url.searchParams);
    };
    this.driverPage.on('request', onRequest);
    return { queries, stop: () => this.driverPage.off('request', onRequest) };
  }
}
