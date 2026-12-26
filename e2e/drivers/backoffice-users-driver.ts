import { expect, type Locator, type Page, type Request, type Response } from '@playwright/test';
import { getVerifyEnv, loginLocalViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export type UserDetailTabLabel = 'Overview' | 'Ledger' | 'Members' | 'Access & credentials';

export type CreateAccountTypeLabel = 'Local user' | 'Local admin' | 'Invoice';

export interface CreateAccountInput {
  type?: CreateAccountTypeLabel;
  firstName: string;
  lastName?: string;
  nickname?: string;
  email: string;
  ofAge?: boolean;
  canGoIntoDebt?: boolean;
  activateImmediately?: boolean;
}

export interface DetailedApiRequest {
  method: string;
  path: string;
  searchParams: URLSearchParams;
  body: unknown;
}

export interface DetailedApiResponse {
  method: string;
  path: string;
  searchParams: URLSearchParams;
  status: number;
}

export interface DetailedApiRecorder {
  requests: DetailedApiRequest[];
  responses: DetailedApiResponse[];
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

export function moneyPattern(cents: number): RegExp {
  const negative = cents < 0;
  const formatted = (Math.abs(cents) / 100).toFixed(2).replace('.', '\\.');
  if (negative) {
    return new RegExp(`(?:-|\u2212)\\s*\u20AC\\s*${formatted}|\u20AC\\s*(?:-|\u2212)${formatted}`);
  }
  return new RegExp(`\u20AC\\s*${formatted}`);
}

export async function patchUserViaApi(
  token: string,
  userId: number,
  body: Record<string, unknown>,
): Promise<void> {
  const { backendUrl } = getVerifyEnv();
  const res = await fetch(`${backendUrl}/users/${userId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PATCH /users/${userId} failed (${res.status}): ${text}`);
  }
}

export class BackofficeUsersDriver extends BackofficeDriver {
  private readonly usersPage: Page;

  public constructor(page: Page) {
    super(page);
    this.usersPage = page;
  }

  public async openDirectory(search = ''): Promise<void> {
    await this.open(`/backoffice/users${search}`);
  }

  public async openUser(userId: number, search = ''): Promise<void> {
    await this.open(`/backoffice/users/${userId}${search}`);
  }

  public async signInAs(
    email: string,
    password: string,
    targetPath = '/backoffice/users',
  ): Promise<string> {
    const auth = await loginLocalViaApi(email, password);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(targetPath);
    return auth.token;
  }

  public searchParam(name: string): string | null {
    return new URL(this.usersPage.url()).searchParams.get(name);
  }

  public async reload(): Promise<void> {
    await this.usersPage.reload();
  }

  public searchInput(): Locator {
    return this.field('Search');
  }

  public typeFilter(): Locator {
    return this.usersPage.getByRole('combobox', { name: 'Type', exact: true });
  }

  public statusFilter(): Locator {
    return this.usersPage.getByRole('combobox', { name: 'Status', exact: true });
  }

  public ageFilter(): Locator {
    return this.usersPage.getByRole('combobox', { name: 'Age', exact: true });
  }

  public deletedOnlySwitch(): Locator {
    return this.usersPage.getByRole('switch', { name: 'Deleted only', exact: true });
  }

  public clearFiltersButton(): Locator {
    return this.usersPage
      .getByTestId('users-filters-card')
      .getByRole('button', { name: 'Clear filters', exact: true });
  }

  public newAccountButton(): Locator {
    return this.button('New account');
  }

  public async selectOption(combobox: Locator, optionLabel: string): Promise<void> {
    await combobox.click();
    await this.usersPage.getByRole('option', { name: optionLabel, exact: true }).click();
  }

  public async openSelectOptions(combobox: Locator): Promise<string[]> {
    await combobox.click();
    const options = this.usersPage.getByRole('option');
    await expect(options.first()).toBeVisible();
    const texts = await options.allInnerTexts();
    await this.usersPage.keyboard.press('Escape');
    return texts;
  }

  public async setSwitch(control: Locator, checked: boolean): Promise<void> {
    const current = await control.getAttribute('aria-checked');
    if (current !== String(checked)) {
      await control.click();
    }
    await expect(control).toHaveAttribute('aria-checked', String(checked));
  }

  public async setCheckbox(control: Locator, checked: boolean): Promise<void> {
    const current = await control.getAttribute('aria-checked');
    if (current !== String(checked)) {
      await control.click();
    }
    await expect(control).toHaveAttribute('aria-checked', String(checked));
  }

  public directoryCard(): Locator {
    return this.usersPage.getByTestId('users-directory-card');
  }

  public createOnlyCard(): Locator {
    return this.usersPage.getByTestId('users-create-only-card');
  }

  public loadingTable(): Locator {
    return this.usersPage.getByTestId('users-directory-card-loading');
  }

  public directoryTable(): Locator {
    return this.main().getByRole('table');
  }

  public columnHeader(name: string): Locator {
    return this.directoryTable().getByRole('columnheader', { name, exact: true });
  }

  public tableRow(text: string | RegExp): Locator {
    return this.directoryTable().getByRole('row').filter({ hasText: text });
  }

  public userLink(name: string | RegExp): Locator {
    return this.directoryTable().getByRole('link', {
      name,
      exact: typeof name === 'string',
    });
  }

  public createDialog(): Locator {
    return this.dialog('New account');
  }

  public async openCreateDialog(): Promise<Locator> {
    await this.newAccountButton().click();
    const dialog = this.createDialog();
    await expect(dialog).toBeVisible();
    return dialog;
  }

  public async fillCreateAccountForm(input: CreateAccountInput): Promise<void> {
    const dialog = this.createDialog();
    if (input.type) {
      await this.selectOption(
        dialog.getByRole('combobox', { name: 'Account type', exact: true }),
        input.type,
      );
    }
    await dialog.getByLabel('First name', { exact: true }).fill(input.firstName);
    if (input.lastName !== undefined) {
      await dialog.getByLabel('Last name', { exact: true }).fill(input.lastName);
    }
    if (input.nickname !== undefined) {
      await dialog.getByLabel('Nickname', { exact: true }).fill(input.nickname);
    }
    await dialog.getByLabel('Email', { exact: true }).fill(input.email);
    if (input.ofAge !== undefined) {
      await this.setCheckbox(
        dialog.getByRole('checkbox', { name: '18+', exact: true }),
        input.ofAge,
      );
    }
    if (input.canGoIntoDebt !== undefined) {
      await this.setCheckbox(
        dialog.getByRole('checkbox', { name: 'Allow negative balance', exact: true }),
        input.canGoIntoDebt,
      );
    }
    if (input.activateImmediately !== undefined) {
      await this.setCheckbox(
        dialog.getByRole('checkbox', { name: 'Activate immediately', exact: true }),
        input.activateImmediately,
      );
    }
  }

  public detailRoot(): Locator {
    return this.usersPage.getByTestId('user-detail-root');
  }

  public detailReady(): Locator {
    return this.usersPage.getByTestId('user-detail-ready');
  }

  public detailSkeleton(): Locator {
    return this.usersPage.getByTestId('user-detail-skeleton');
  }

  public detailBadges(): Locator {
    return this.usersPage.getByTestId('user-detail-badges');
  }

  public detailTabs(): Locator {
    return this.usersPage.getByTestId('user-detail-tabs');
  }

  public balanceSection(): Locator {
    return this.usersPage.getByTestId('user-detail-balance');
  }

  public balanceAmount(): Locator {
    return this.usersPage.getByTestId('user-balance-amount');
  }

  public finesSection(): Locator {
    return this.usersPage.getByTestId('user-fines-section');
  }

  public backToUsersLink(): Locator {
    return this.main().getByRole('link', { name: 'Users', exact: true });
  }

  public tab(name: UserDetailTabLabel): Locator {
    return this.usersPage.getByRole('tab', { name, exact: true });
  }

  public async openTab(name: UserDetailTabLabel): Promise<void> {
    const target = this.tab(name);
    await target.click();
    await expect(target).toHaveAttribute('aria-selected', 'true');
  }

  public tabPanel(): Locator {
    return this.usersPage.getByRole('tabpanel');
  }

  public switchControl(label: string): Locator {
    return this.usersPage.getByRole('checkbox', { name: label, exact: true });
  }

  public readOnlyField(fieldKey: string): Locator {
    return this.usersPage.getByTestId(`readonly-${fieldKey}`);
  }

  public saveChangesButton(): Locator {
    return this.button('Save changes');
  }

  public waiveFinesDialog(): Locator {
    return this.dialog('Waive fines');
  }

  public convertDialog(title: 'Convert to Local user' | 'Convert to Member'): Locator {
    return this.dialog(title);
  }

  public deleteDialog(fullName: string): Locator {
    return this.dialog(`Delete ${fullName}?`);
  }

  public reopenDialog(fullName: string): Locator {
    return this.dialog(`Reopen ${fullName}?`);
  }

  public ledgerList(): Locator {
    return this.usersPage.getByRole('group', { name: 'Financial history', exact: true });
  }

  public ledgerEntryButton(text: string | RegExp): Locator {
    return this.ledgerList().getByRole('button').filter({ hasText: text });
  }

  public ledgerDialog(name?: string | RegExp): Locator {
    return this.usersPage.getByRole(
      'dialog',
      name === undefined ? undefined : { name, exact: typeof name === 'string' },
    );
  }

  public async closeDialogWithEscape(): Promise<void> {
    await this.usersPage.keyboard.press('Escape');
    await expect(this.usersPage.getByRole('dialog')).toHaveCount(0);
  }

  public membersTable(): Locator {
    return this.tabPanel().getByRole('table');
  }

  public memberLink(name: string | RegExp): Locator {
    return this.membersTable().getByRole('link', {
      name,
      exact: typeof name === 'string',
    });
  }

  public pinDialog(): Locator {
    return this.dialog('Set 4-digit PIN');
  }

  public nfcDialog(): Locator {
    return this.dialog('Link NFC card');
  }

  public passwordDialog(): Locator {
    return this.dialog('Set local password');
  }

  public apiKeyConfirmDialog(): Locator {
    return this.dialog('Generate a new API key?');
  }

  public apiKeyGeneratedDialog(): Locator {
    return this.dialog('New API key generated');
  }

  public apiKeyRevokeDialog(): Locator {
    return this.dialog('Revoke API key?');
  }

  public waitForApiResponse(
    method: string,
    path: string | RegExp,
    matchSearch?: (params: URLSearchParams) => boolean,
  ): Promise<Response> {
    return this.usersPage.waitForResponse((res) => {
      const url = new URL(res.url());
      const apiPath = url.pathname.replace('/api/v1', '');
      const matches = typeof path === 'string' ? apiPath === path : path.test(apiPath);
      if (!matches || res.request().method() !== method) return false;
      return matchSearch ? matchSearch(url.searchParams) : true;
    });
  }

  public recordDetailedApiTraffic(): DetailedApiRecorder {
    const requests: DetailedApiRequest[] = [];
    const responses: DetailedApiResponse[] = [];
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
    this.usersPage.on('request', onRequest);
    this.usersPage.on('response', onResponse);
    return {
      requests,
      responses,
      stop: () => {
        this.usersPage.off('request', onRequest);
        this.usersPage.off('response', onResponse);
      },
    };
  }
}
