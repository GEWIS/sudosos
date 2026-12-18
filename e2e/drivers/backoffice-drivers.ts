import type { Page } from '@playwright/test';
import { WalletSessionDriver } from './session-drivers';

export class BackofficeDriver extends WalletSessionDriver {
  private readonly backofficePage: Page;

  public constructor(page: Page) {
    super(page);
    this.backofficePage = page;
  }

  public nextParam(): string | null {
    return new URL(this.backofficePage.url()).searchParams.get('next');
  }

  public region(name: string) {
    return this.backofficePage.getByRole('region', { name });
  }

  public noSectionsYet() {
    return this.backofficePage.getByText('No sections yet');
  }

  public walletLink() {
    return this.backofficePage.getByRole('banner').getByRole('link', { name: 'Go to Wallet' });
  }

  public maintenanceNotice() {
    return this.status(/SudoSOS is in maintenance/);
  }

  public ldapForm() {
    return this.backofficePage.getByRole('form', { name: 'Sign in with your GEWIS account' });
  }
}
