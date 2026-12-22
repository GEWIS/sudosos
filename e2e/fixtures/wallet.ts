import { test as base, expect } from '@playwright/test';
import { BalanceDriver } from '../drivers/balance-driver';
import { scenario } from './scenario';

export const test = base.extend<{ wallet: BalanceDriver }>({
  wallet: async ({ page }, run) => {
    await scenario.reset();
    let confirmations = 0;
    await page.exposeFunction('recordConfirmation', () => {
      confirmations++;
    });
    await page.route('https://js.stripe.com/**', (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: `
    window.Stripe = key => {
      if(key !== 'pk_test_sudosos_verify') throw Error('Unexpected Stripe configuration');
      return {
        elements: ({clientSecret}) => {
          if (!/^pi_verify_\\d+_secret_verify$/.test(clientSecret)) throw Error('Unexpected intent');
          return {create: () => ({mount() {},destroy() {}})};
        },
        confirmPayment: async ({confirmParams}) => {
          await window.recordConfirmation();
          const url = new URL(confirmParams.return_url);
          if (url.origin !== location.origin || [...url.searchParams.keys()].join() !== 'depositId') throw Error('Invalid return');
          url.searchParams.set('redirect_status','succeeded');
          url.searchParams.set('payment_intent_client_secret','synthetic');
          location.replace(url);
          return new Promise(()=>{});
        }
      };
    }`,
      }),
    );
    const driver = new BalanceDriver(page);
    await run(driver);
    const posts = driver.requests.filter((r) => r === 'POST /stripe/deposits');
    expect(posts).toHaveLength(driver.expectedPosts);
    expect(confirmations).toBe(driver.confirmations);
  },
});
test.use({ trace: 'off', video: 'off' });
test.setTimeout(60000);
