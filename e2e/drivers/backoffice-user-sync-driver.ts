import { expect, type Locator, type Page } from '@playwright/test';
import { loginLocalViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export class BackofficeUserSyncDriver extends BackofficeDriver {
  private readonly syncPage: Page;

  public constructor(page: Page) {
    super(page);
    this.syncPage = page;
  }

  public async openUserSync(): Promise<void> {
    await this.open('/backoffice/operations/user-sync');
  }

  public async signInAs(
    email: string,
    password: string,
    targetPath = '/backoffice/operations/user-sync',
  ): Promise<string> {
    const auth = await loginLocalViaApi(email, password);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(targetPath);
    return auth.token;
  }

  public async loginToUserSync(email: string, password: string): Promise<string> {
    const token = await this.signInAs(email, password);
    await expect(this.heading('User sync preview', { level: 1 })).toBeVisible();
    return token;
  }

  public wipNotice(): Locator {
    return this.syncPage.getByTestId('user-sync-wip');
  }

  public wipContent(): Locator {
    return this.syncPage.getByTestId('user-sync-wip-content');
  }

  public wipLink(): Locator {
    return this.wipNotice().getByRole('link', {
      name: 'See PR #54 for the backend update.',
      exact: true,
    });
  }

  public explanationButton(): Locator {
    return this.syncPage.getByRole('button', { name: 'How this works', exact: true });
  }

  public explanationDialog(): Locator {
    return this.syncPage.getByRole('dialog', { name: 'What this preview does', exact: true });
  }

  public controls(): Locator {
    return this.syncPage.getByTestId('user-sync-controls');
  }

  public sourceSelect(): Locator {
    return this.syncPage.getByRole('combobox', { name: 'Sync source', exact: true });
  }

  public async selectSource(label: string): Promise<void> {
    await this.sourceSelect().click();
    await this.syncPage.getByRole('option', { name: label, exact: true }).click();
    await expect(this.sourceSelect()).toHaveText(label);
  }

  public runButton(): Locator {
    return this.syncPage.getByRole('button', { name: /^Run preview/ });
  }

  public retryButton(): Locator {
    return this.syncPage.getByRole('button', { name: 'Retry', exact: true });
  }

  public summary(): Locator {
    return this.syncPage.getByTestId('user-sync-summary');
  }

  public count(category: 'passed' | 'failed' | 'skipped'): Locator {
    return this.syncPage.getByTestId(`user-sync-count-${category}`);
  }

  public results(): Locator {
    return this.syncPage.getByTestId('user-sync-results');
  }

  public emptyState(): Locator {
    return this.syncPage.getByTestId('user-sync-empty');
  }

  public errorAlert(): Locator {
    return this.syncPage.getByTestId('user-sync-error');
  }

  public tab(category: 'Passed' | 'Failed' | 'Skipped'): Locator {
    return this.syncPage.getByRole('tab', { name: new RegExp(`^${category}`) });
  }

  public async openTab(category: 'Passed' | 'Failed' | 'Skipped'): Promise<void> {
    await this.tab(category).click();
    await expect(this.tab(category)).toHaveAttribute('data-state', 'active');
  }

  public row(name: string): Locator {
    return this.syncPage.getByRole('tabpanel').getByRole('row').filter({ hasText: name });
  }

  public userLink(name: string): Locator {
    return this.syncPage.getByRole('tabpanel').getByRole('link', { name, exact: true });
  }
}
