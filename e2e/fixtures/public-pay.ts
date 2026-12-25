import { test as base, expect } from '@playwright/test';
import { PublicPayDriver } from '../drivers/public-pay-driver';
import { saveProof } from './proof';
import { scenario } from './scenario';

export const test = base.extend<{ pay: PublicPayDriver }>({
  pay: async ({ page }, run) => {
    await scenario.reset();
    const driver = new PublicPayDriver(page);
    await driver.stubStripe();
    await run(driver);
  },
});

export const proof = (pay: PublicPayDriver, name: string) =>
  saveProof(pay.tab, `wallet-public-pay-${name}`, { phone: true, maskTimestamps: true });

export { expect };
