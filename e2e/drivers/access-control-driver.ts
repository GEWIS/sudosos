import { expect, type Locator, type Page, type Request, type Response, type Route } from '@playwright/test';
import { getVerifyEnv } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';
import { WalletSessionDriver } from './session-drivers';

export type RoleDetailTabLabel = 'Permissions' | 'People';

export interface ApiTimelineEvent {
  kind: 'request' | 'response';
  method: string;
  path: string;
  search: string;
  status?: number;
}

export interface ApiTimeline {
  events: ApiTimelineEvent[];
  stop: () => void;
}

export interface HeldReads {
  release: () => void;
  dispose: () => Promise<void>;
}

export interface PermissionPick {
  resource: string;
  action: string;
  scope: string;
}

export interface ApiCallResult {
  status: number;
  body: unknown;
}

const API_PREFIX = '/api/v1';

function apiPathOf(url: URL): string {
  return url.pathname.slice(API_PREFIX.length);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function callApiAs(
  token: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<ApiCallResult> {
  const res = await fetch(`${getVerifyEnv().backendUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown = text;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = text;
    }
  }
  return { status: res.status, body: parsed };
}

export class AccessControlDriver extends BackofficeDriver {
  private readonly accessPage: Page;

  public constructor(page: Page) {
    super(page);
    this.accessPage = page;
  }

  public async signInThroughWallet(email: string, password: string): Promise<string> {
    const wallet = new WalletSessionDriver(this.accessPage);
    await wallet.open('/login');
    expect((await wallet.loginLocally(email, password)).status()).toBe(200);
    await expect(wallet.heading('Your balance')).toBeVisible();
    const token = await wallet.storedToken();
    if (!token) {
      throw new Error(`No stored token after signing in as ${email}`);
    }
    await this.open('/backoffice');
    await expect(this.sidebarNav()).toBeVisible();
    return token;
  }

  public async signInMemberThroughWallet(userId: number): Promise<string> {
    const wallet = new WalletSessionDriver(this.accessPage);
    const auth = await wallet.signInMock(userId);
    await expect(wallet.heading('Your balance')).toBeVisible();
    await this.open('/backoffice');
    await expect(this.sidebarNav()).toBeVisible();
    return (await this.storedToken()) ?? auth.token;
  }

  public async openList(search = ''): Promise<void> {
    await this.open(`/backoffice/access-control${search}`);
  }

  public async openRole(roleId: number, search = ''): Promise<void> {
    await this.open(`/backoffice/access-control/roles/${roleId}${search}`);
  }

  public sidebarLink(name: string): Locator {
    return this.sidebarNav().getByRole('link', { name, exact: true });
  }

  public async sidebarLinkNames(): Promise<string[]> {
    const texts = await this.sidebarNav().getByRole('link').allTextContents();
    return texts.map((text) => text.trim());
  }

  public async openFromSidebar(): Promise<void> {
    await this.sidebarLink('Access control').click();
    await expect(this.listHeading()).toBeVisible();
  }

  public listHeading(): Locator {
    return this.heading('Access control', { level: 1 });
  }

  public roleHeading(name: string): Locator {
    return this.heading(new RegExp(`^${escapeRegExp(name)}(\\s|$)`), { level: 1 });
  }

  public notFoundHeading(): Locator {
    return this.heading('Page not found', { level: 1 });
  }

  public backToOverviewLink(): Locator {
    return this.main().getByRole('link', { name: /^Back to overview$/i });
  }

  public breadcrumb(): Locator {
    return this.main().getByRole('navigation', { name: 'Breadcrumb' });
  }

  public backLink(): Locator {
    return this.breadcrumb().getByRole('link', { name: 'Access control', exact: true });
  }

  public filterField(): Locator {
    return this.field('Filter roles');
  }

  public rolesTable(): Locator {
    return this.main().getByRole('table');
  }

  public columnHeader(name: string): Locator {
    return this.main().getByRole('columnheader', { name, exact: true });
  }

  public roleRow(name: string): Locator {
    return this.rolesTable()
      .getByRole('row')
      .filter({ has: this.accessPage.getByRole('cell', { name, exact: true }) });
  }

  public rowCell(row: Locator, name: string | RegExp): Locator {
    return row.getByRole('cell', { name, exact: typeof name === 'string' });
  }

  public async openRoleFromList(name: string): Promise<number> {
    await this.roleRow(name).getByRole('cell', { name, exact: true }).click();
    await expect(this.roleHeading(name)).toBeVisible();
    return this.roleIdFromUrl();
  }

  public roleIdFromUrl(): number {
    const match = /\/access-control\/roles\/(\d+)/.exec(this.pathname());
    if (!match) {
      throw new Error(`Not on a role detail page: ${this.pathname()}`);
    }
    return Number(match[1]);
  }

  public loadingStatus(): Locator {
    return this.status('Loading roles');
  }

  public tabList(): Locator {
    return this.main().getByRole('tablist');
  }

  public tab(name: RoleDetailTabLabel): Locator {
    return this.main().getByRole('tab', { name, exact: true });
  }

  public tabPanel(): Locator {
    return this.main().getByRole('tabpanel');
  }

  public permissionsTable(): Locator {
    return this.tabPanel().getByRole('table');
  }

  public newRoleButton(): Locator {
    return this.main().getByRole('button', { name: 'New role', exact: true });
  }

  public renameButton(): Locator {
    return this.main().getByRole('button', { name: 'Rename', exact: true });
  }

  public deleteButton(): Locator {
    return this.main().getByRole('button', { name: 'Delete', exact: true });
  }

  public addPermissionButton(): Locator {
    return this.main().getByRole('button', { name: 'Add permission', exact: true });
  }

  public removePermissionButtons(): Locator {
    return this.tabPanel().getByRole('button', { name: /^Remove\b/ });
  }

  public addPermissionDialog(): Locator {
    return this.dialog('Add permission');
  }

  public async openAddPermissionDialog(): Promise<Locator> {
    await this.addPermissionButton().click();
    const dialog = this.addPermissionDialog();
    await expect(dialog).toBeVisible();
    return dialog;
  }

  public dialogSelect(dialog: Locator, label: string): Locator {
    return dialog.getByRole('combobox', { name: label, exact: true });
  }

  public dialogRadio(dialog: Locator, label: string): Locator {
    return dialog.getByRole('radio', { name: label, exact: true });
  }

  public dialogCheckbox(dialog: Locator, label: string): Locator {
    return dialog.getByRole('checkbox', { name: label, exact: true });
  }

  public async pickPermission(
    dialog: Locator,
    { resource, action, scope }: PermissionPick,
  ): Promise<void> {
    for (const [label, option] of [
      ['Resource', resource],
      ['Action', action],
    ] as const) {
      await this.dialogSelect(dialog, label).click();
      await this.accessPage.getByRole('option', { name: option, exact: true }).click();
      await expect(this.dialogSelect(dialog, label)).toHaveText(option);
    }
    await this.dialogRadio(dialog, scope).click();
    await expect(this.dialogRadio(dialog, scope)).toBeChecked();
  }

  public async failFirstPost(path: string): Promise<() => Promise<void>> {
    const matcher = (url: URL) => url.pathname === `${API_PREFIX}${path}`;
    let failed = false;
    const handler = async (route: Route) => {
      if (route.request().method() !== 'POST' || failed) {
        await route.continue();
        return;
      }
      failed = true;
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify('Internal server error.'),
      });
    };
    await this.accessPage.route(matcher, handler);
    return () => this.accessPage.unroute(matcher, handler);
  }

  public newRoleDialog(): Locator {
    return this.dialog('New role');
  }

  public renameDialog(): Locator {
    return this.dialog('Rename role');
  }

  public deleteDialog(roleName: string): Locator {
    return this.dialog(`Delete ${roleName}?`);
  }

  public confirmDialog(text: string | RegExp): Locator {
    return this.accessPage.getByRole('dialog').filter({ hasText: text });
  }

  public dialogButton(dialog: Locator, name: string): Locator {
    return dialog.getByRole('button', { name, exact: true });
  }

  public dialogNameField(dialog: Locator): Locator {
    return dialog.getByLabel('Name', { exact: true });
  }

  public async openNewRoleDialog(): Promise<Locator> {
    await this.newRoleButton().click();
    const dialog = this.newRoleDialog();
    await expect(dialog).toBeVisible();
    return dialog;
  }

  public async openRenameDialog(): Promise<Locator> {
    await this.renameButton().click();
    const dialog = this.renameDialog();
    await expect(dialog).toBeVisible();
    return dialog;
  }

  public async openDeleteDialog(roleName: string): Promise<Locator> {
    await this.deleteButton().click();
    const dialog = this.deleteDialog(roleName);
    await expect(dialog).toBeVisible();
    return dialog;
  }

  public removePermissionButton(permissionLabel: string): Locator {
    return this.tabPanel().getByRole('button', { name: `Remove ${permissionLabel}` });
  }

  public async openRemovePermissionConfirm(
    text: string | RegExp,
    permissionLabel?: string,
  ): Promise<Locator> {
    const button = permissionLabel
      ? this.removePermissionButton(permissionLabel)
      : this.removePermissionButtons().first();
    await button.click();
    const dialog = this.confirmDialog(text);
    await expect(dialog).toBeVisible();
    return dialog;
  }

  public peopleTable(): Locator {
    return this.tabPanel().getByRole('table');
  }

  public personRow(name: string): Locator {
    return this.peopleTable()
      .getByRole('row')
      .filter({ has: this.accessPage.getByRole('cell', { name, exact: true }) });
  }

  public assignPersonButton(): Locator {
    return this.main().getByRole('button', { name: 'Assign person', exact: true });
  }

  public removePersonButton(name: string): Locator {
    return this.tabPanel().getByRole('button', { name: `Remove ${name}`, exact: true });
  }

  public async openPeopleTab(): Promise<void> {
    await this.tab('People').click();
    await expect(this.tab('People')).toHaveAttribute('aria-selected', 'true');
    await expect(this.tabPanel().getByRole('status')).toHaveCount(0);
  }

  public async openAssignDialog(roleName: string): Promise<Locator> {
    await this.assignPersonButton().click();
    const dialog = this.dialog(`Assign ${roleName}`);
    await expect(dialog).toBeVisible();
    return dialog;
  }

  public personSearch(dialog: Locator): Locator {
    return dialog.getByRole('combobox', { name: 'Search by name or member number', exact: true });
  }

  public personOption(dialog: Locator, name: string): Locator {
    return dialog.getByRole('option', { name: new RegExp(`^${escapeRegExp(name)}`) });
  }

  public async pickPerson(dialog: Locator, search: string, name: string): Promise<void> {
    await this.personSearch(dialog).fill(search);
    await this.personOption(dialog, name).click();
    await expect(this.personSearch(dialog)).toHaveValue(name);
  }

  public async openRemovePersonConfirm(name: string, text: string | RegExp): Promise<Locator> {
    await this.removePersonButton(name).click();
    const dialog = this.confirmDialog(text);
    await expect(dialog).toBeVisible();
    return dialog;
  }

  public async cancelDialog(dialog: Locator): Promise<void> {
    await this.dialogButton(dialog, 'Cancel').click();
    await expect(this.accessPage.getByRole('dialog')).toHaveCount(0);
  }

  public async submitDialog(
    dialog: Locator,
    buttonName: string,
    method: string,
    path: string | RegExp,
  ): Promise<Response> {
    const [response] = await Promise.all([
      this.waitForApiResponse(method, path),
      this.dialogButton(dialog, buttonName).click(),
    ]);
    return response;
  }

  public waitForApiResponse(method: string, path: string | RegExp): Promise<Response> {
    return this.accessPage.waitForResponse((res) => {
      const url = new URL(res.url());
      if (!url.pathname.startsWith(`${API_PREFIX}/`) || res.request().method() !== method) {
        return false;
      }
      const apiPath = apiPathOf(url);
      return typeof path === 'string' ? apiPath === path : path.test(apiPath);
    });
  }

  public recordApiTimeline(): ApiTimeline {
    const events: ApiTimelineEvent[] = [];
    const onRequest = (request: Request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith(`${API_PREFIX}/`)) {
        events.push({
          kind: 'request',
          method: request.method(),
          path: apiPathOf(url),
          search: url.search,
        });
      }
    };
    const onResponse = (response: Response) => {
      const url = new URL(response.url());
      if (url.pathname.startsWith(`${API_PREFIX}/`)) {
        events.push({
          kind: 'response',
          method: response.request().method(),
          path: apiPathOf(url),
          search: url.search,
          status: response.status(),
        });
      }
    };
    this.accessPage.on('request', onRequest);
    this.accessPage.on('response', onResponse);
    return {
      events,
      stop: () => {
        this.accessPage.off('request', onRequest);
        this.accessPage.off('response', onResponse);
      },
    };
  }

  public async holdRoleReads(): Promise<HeldReads> {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const matcher = (url: URL) => /^\/api\/v1\/rbac\/roles(\/\d+)?$/.test(url.pathname);
    const handler = async (route: Route) => {
      if (route.request().method() === 'GET') {
        await gate;
      }
      await route.continue();
    };
    await this.accessPage.route(matcher, handler);
    return {
      release: () => release(),
      dispose: () => this.accessPage.unroute(matcher, handler),
    };
  }
}
