import { expect, type Locator, type Page } from '@playwright/test';
import { loginLocalViaApi } from '../fixtures/scenario';
import { BackofficeDriver } from './backoffice-driver';

export class BackofficeServerSettingsDriver extends BackofficeDriver {
  private readonly settingsPage: Page;

  public constructor(page: Page) {
    super(page);
    this.settingsPage = page;
  }

  public async openServerSettings(): Promise<void> {
    await this.open('/backoffice/operations/server-settings');
  }

  public async signInAs(
    email: string,
    password: string,
    targetPath = '/backoffice/operations/server-settings',
  ): Promise<string> {
    const auth = await loginLocalViaApi(email, password);
    await this.open('/backoffice/login');
    await this.storeToken(auth.token);
    await this.open(targetPath);
    return auth.token;
  }

  public async loginToServerSettings(email: string, password: string): Promise<string> {
    const token = await this.signInAs(email, password);
    await expect(this.heading('Server settings', { level: 1 })).toBeVisible();
    return token;
  }

  public maintenanceCard(): Locator {
    return this.settingsPage.getByTestId('maintenance-settings-card');
  }

  public wrappedCard(): Locator {
    return this.settingsPage.getByTestId('wrapped-settings-card');
  }

  public maintenanceSwitch(): Locator {
    return this.maintenanceCard().getByRole('switch', { name: 'Maintenance mode active' });
  }

  public wrappedSwitch(): Locator {
    return this.wrappedCard().getByRole('switch', { name: 'Wrapped visible' });
  }

  public serviceMessageCard(): Locator {
    return this.settingsPage.getByTestId('service-message-card');
  }

  public serviceMessageField(): Locator {
    return this.serviceMessageCard().getByRole('textbox', { name: 'Message' });
  }

  public serviceMessagePreview(): Locator {
    return this.serviceMessageCard().getByRole('note');
  }

  public saveServiceMessageButton(): Locator {
    return this.serviceMessageCard().getByRole('button', { name: 'Save message' });
  }

  public maintenanceConfirmDialog(): Locator {
    return this.dialog('Enable maintenance mode?');
  }

  public async openMaintenanceConfirm(): Promise<Locator> {
    await this.maintenanceSwitch().click();
    const dialog = this.maintenanceConfirmDialog();
    await expect(dialog).toBeVisible();
    return dialog;
  }
}
