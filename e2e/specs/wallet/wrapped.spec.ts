import path from 'node:path';
import { test as base, expect } from '@playwright/test';
import { ANNOUNCEMENT, WrappedDriver, type WrappedSale } from '../../drivers/wrapped-driver';
import { getVerifyEnv, scenario } from '../../fixtures/scenario';

const test = base.extend<{ wrapped: WrappedDriver }>({
  wrapped: async ({ page }, run) => {
    await scenario.reset();
    await scenario.setWrappedEnabled(true);
    await run(new WrappedDriver(page));
    await scenario.setMaintenance(false);
    await scenario.setWrappedEnabled(false);
  },
});
test.use({ actionTimeout: 10_000, trace: 'off', video: 'off' });
test.setTimeout(120_000);

const anna = 'anna@example.test';
const bram = 'bram@example.test';
const carl = 'carl@example.test';
const dana = 'dana@example.test';
const dirk = 'dirk@example.test';
const eva = 'eva@example.test';
const finn = 'finn@example.test';
const gwen = 'gwen@example.test';

function member(wrapped: WrappedDriver, email: string, firstName: string) {
  return wrapped.arrange(email, { firstName });
}

function purchase(buyer: string, at: string, amount = 2): WrappedSale {
  return { organ: 'BAC', buyer, at, items: [{ product: 'Cola', amount }] };
}

const wrappedRequests = (requests: string[]) => requests.filter((request) => request.includes('wrapped'));

test('S1: The wallet home announces Wrapped until the member dismisses it', async ({ wrapped: w, page }) => {
  const user = await member(w, anna, 'Anna');
  await w.sell([purchase(anna, '2027-03-04T20:00:00+01:00')]);
  await w.nightlyRun();
  const home = w.recordApiRequests();
  await w.signIn(user);
  await expect(w.announcement()).toBeVisible();
  await w.proofWithoutMovingOn('wrapped-s1-announcement');
  await w.useSize('phone');
  await w.proofWithoutMovingOn('wrapped-s1-announcement-phone');
  await w.useSize('laptop');

  await w.announcement().getByRole('button', { name: 'Dismiss' }).click();
  await expect(w.announcement()).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('balance')).toBeVisible();
  await w.openMenu();
  await expect(w.wrappedMenuItem()).toBeVisible();
  await expect(page.getByText(ANNOUNCEMENT)).toHaveCount(0);
  home.stop();
  expect(wrappedRequests(home.requests)).toContain(`GET /users/${user.id}/wrapped`);
  expect(home.requests.filter((request) => request.startsWith('POST'))).toEqual([]);
  await w.wrappedMenuItem().click();
  await expect(w.storyCard('Welcome')).toContainText('Your 2027');

  await page.evaluate((id) => localStorage.setItem(`sudosos_wrapped_dismissed_${id}`, '2026'), user.id);
  await w.open('/');
  await w.announcement().getByRole('link', { name: 'Open it' }).click();
  await expect(w.storyCard('Welcome')).toBeVisible();
});

test('S1b: The announcement names no year to a member whose last Wrapped is a year old', async ({ wrapped: w }) => {
  const user = await member(w, gwen, 'Gwen');
  await w.sell([purchase(gwen, '2026-03-04T20:00:00+01:00'), purchase(gwen, '2027-03-04T20:00:00+01:00')]);
  await w.nightlyRun(2026);
  await w.signIn(user);
  await expect(w.announcement()).toBeVisible();
  await expect(w.announcement()).not.toContainText(/20\d\d/);
  await w.announcement().getByRole('link', { name: 'Open it' }).click();
  await expect(w.storyCard('Welcome')).toContainText('Your 2027');
  expect((await w.stored(gwen)).wrapped.map((row) => row.year)).toEqual([2026, 2027]);
});

test('S1c: The balance loads when the Wrapped requests fail', async ({ wrapped: w, page }) => {
  const user = await member(w, anna, 'Anna');
  await page.route('**/api/v1/**/wrapped*', (route) => route.fulfill({ status: 500, json: {} }));
  await w.signIn(user);
  await expect(page.getByTestId('balance')).toContainText('€');
  await expect(w.announcement()).toHaveCount(0);
});

test('S2: Someone who only just allowed data use gets their Wrapped on the spot', async ({ wrapped: w, page }) => {
  const annaUser = await member(w, anna, 'Anna');
  const dirkUser = await member(w, dirk, 'Dirk');
  await w.sell([purchase(anna, '2027-02-04T20:00:00+01:00'), purchase(dirk, '2027-03-04T20:00:00+01:00')]);
  await w.changeAccount(dirk, { dataUse: false });
  await w.nightlyRun();
  expect((await w.stored(dirk)).wrapped).toEqual([]);

  await w.signIn(dirkUser);
  await w.openProfile();
  await w.loaded();
  await w.openSetting('Data use');
  await w.saveConsent(() => w.consentSwitch().click());
  await w.open('/');
  await expect(page.getByTestId('balance')).toBeVisible();
  await w.openMenu();
  await expect(w.wrappedMenuItem()).toBeVisible();
  await expect(page.getByText(ANNOUNCEMENT)).toHaveCount(0);
  expect((await w.stored(dirk)).wrapped).toEqual([]);

  await page.route('**/api/v1/users/*/wrapped', async (route) => {
    if (route.request().method() === 'POST') await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await w.wrappedMenuItem().click();
  await expect(w.status('Getting your Wrapped ready')).toBeVisible();
  await expect(w.storyCard('Welcome')).toContainText('Hi Dirk');
  await page.unroute('**/api/v1/users/*/wrapped');
  expect(await w.stored(dirk)).toMatchObject({ wrapped: [{ year: 2027, transactionCount: 1 }], madeOnTheSpot: 1 });

  await w.button('Close').click();
  await expect(w.announcement()).toBeVisible();
  await w.openFromMenu();
  await expect(w.storyCard('Welcome')).toBeVisible();
  expect((await w.stored(dirk)).madeOnTheSpot).toBe(1);

  await w.signIn(annaUser);
  await w.openWrapped();
  await expect(w.storyCard('Welcome')).toContainText('Hi Anna');
  expect((await w.stored(anna)).madeOnTheSpot).toBe(0);
});

test('S3: A member goes through their year at their own pace', async ({ wrapped: w, page }) => {
  const user = await member(w, anna, 'Anna');
  await w.sell([
    purchase(anna, '2026-03-04T16:00:00+01:00', 1),
    purchase(anna, '2026-03-04T17:30:00+01:00', 1),
    purchase(anna, '2027-03-02T20:00:00+01:00', 1),
    purchase(anna, '2027-03-04T21:00:00+01:00', 3),
    purchase(anna, '2027-03-04T22:00:00+01:00', 2),
    purchase(anna, '2027-03-05T02:00:00+01:00', 2),
    purchase(anna, '2027-04-08T20:00:00+02:00', 1),
    purchase(anna, '2027-05-20T20:00:00+02:00', 3),
  ]);
  await w.nightlyRun(2026);
  await w.nightlyRun();
  await w.useSize('phone');
  await w.signIn(user);
  await w.openProfile();
  await w.openFromMenu();
  await expect(w.storyCard('Welcome')).toBeVisible();
  await expect(w.storyCard('Purchases')).toBeVisible({ timeout: 12_000 });
  await w.pause();

  const deck = w.recordApiRequests();
  await expect(w.storyCard('Purchases')).toContainText('You made6purchasesThat’s 4 more than in 2026');
  await w.proofWithoutMovingOn('wrapped-s3-purchases');
  await w.next('Your year');
  await expect(w.storyCard('Your year')).toContainText('Thursday, March 4: 3 purchases');
  await expect(w.storyCard('Your year')).toContainText('In 2026 that was Wednesday, March 4, with 2 purchases');
  await expect(w.storyCard('Your year').getByRole('img')).toHaveAccessibleName(/on 4 days/);
  await w.proofWithoutMovingOn('wrapped-s3-year');

  await page.keyboard.press('ArrowRight');
  await expect(w.storyCard('Rhythm')).toContainText('Thursday');
  await expect(w.storyCard('Rhythm')).toContainText('In 2026 that was Wednesday');
  await expect(w.storyCard('Rhythm')).toContainText('20:00 to 21:00');
  await page.keyboard.press('ArrowLeft');
  await expect(w.storyCard('Your year')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(w.storyCard('Rhythm')).toBeVisible();
  await w.swipe(0.8, 0.2);
  await expect(w.storyCard('Streak')).toContainText('You bought something on');
  await w.swipe(0.2, 0.8);
  await expect(w.storyCard('Rhythm')).toBeVisible();
  await w.tapAt(0.8);
  await expect(w.storyCard('Streak')).toBeVisible();
  await w.tapAt(0.1);
  await expect(w.storyCard('Rhythm')).toBeVisible();
  expect(w.search()).toBe('?card=4');
  deck.stop();
  expect(deck.requests).toEqual([]);

  await w.openWrapped('?card=7');
  await expect(w.storyCard('Total spent')).toContainText('In total you spent€18.00');
  await expect(w.storyCard('Total spent')).toContainText('That’s €15.00 more than in 2026');
  await w.pause();
  await w.proofWithoutMovingOn('wrapped-s3-total-spent');
  await w.next('Where it went');
  await w.openWrapped('?card=10');
  await expect(w.storyCard('Archetype')).toContainText('All of this makes you theDriver');
  await expect(w.storyCard('Archetype')).toContainText('Just like in 2026');
  await w.openProfile();
  await w.openFromMenu();
  await expect(w.storyCard('Welcome')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Profile', level: 1 })).toBeVisible();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await w.openWrapped('?card=2');
  await expect(w.storyCard('Purchases')).toBeVisible();
  await expect(w.button('Pause')).toHaveCount(0);
  await page.waitForTimeout(9_000);
  await expect(w.storyCard('Purchases')).toBeVisible();
  await w.next('Your year');
  await w.openWrapped('?card=99');
  await expect(w.storyCard('Welcome')).toBeVisible();
});

test('S3b: Closing a deck that was opened directly goes to the wallet home', async ({ wrapped: w, page }) => {
  const user = await member(w, anna, 'Anna');
  await w.sell([purchase(anna, '2027-03-04T20:00:00+01:00')]);
  await w.signIn(user);
  const tab = await page.context().newPage();
  const direct = new WrappedDriver(tab);
  await direct.openWrapped();
  await expect(direct.storyCard('Welcome')).toBeVisible();
  await direct.button('Close').click();
  await expect(tab.getByTestId('balance')).toBeVisible();
  await tab.close();
});

test('S3c: The deck opens without comparisons when the year before cannot be loaded', async ({ wrapped: w, page }) => {
  const user = await member(w, anna, 'Anna');
  await w.sell([purchase(anna, '2026-03-04T16:00:00+01:00'), purchase(anna, '2027-03-04T20:00:00+01:00')]);
  await w.nightlyRun(2026);
  await w.nightlyRun();
  await w.signIn(user);
  await page.route('**/api/v1/users/*/wrapped?year=2026', (route) => route.fulfill({ status: 500, json: {} }));
  await w.openWrapped('?card=2');
  await expect(w.storyCard('Purchases')).toContainText('That’s exactly as many as in 2026');
  await w.next('Your year');
  await expect(w.storyCard('Your year')).toContainText('Thursday, March 4');
  await expect(w.storyCard('Your year')).not.toContainText('In 2026');
});

test('S4: Serving at the bar gives a card for each organ', async ({ wrapped: w }) => {
  const user = await member(w, bram, 'Bram');
  await member(w, anna, 'Anna');
  await member(w, carl, 'Carl');
  await member(w, dana, 'Dana');
  const serve = (organ: string, seller: string, day: number): WrappedSale => ({
    organ,
    seller,
    buyer: anna,
    at: `2027-03-${String(day).padStart(2, '0')}T21:00:00+01:00`,
    items: [{ product: 'Beer', amount: 2 }],
  });
  await w.sell([
    serve('BAC', bram, 1),
    serve('BAC', bram, 2),
    serve('BAC', bram, 3),
    serve('BAC', carl, 4),
    serve('BAC', dana, 5),
    serve('Cie', bram, 6),
  ]);
  await w.nightlyRun();
  await w.signIn(user);
  await w.openWrapped();
  await expect(w.storyCard('Welcome')).toBeVisible();
  await w.next('Serving for BAC');
  await expect(w.storyCard('Serving for BAC')).toContainText('1stof 3');
  await expect(w.storyCard('Serving for BAC')).toContainText('€6.00');
  await w.pause();
  await w.useSize('phone');
  await w.proofWithoutMovingOn('wrapped-s4-organ');
  await w.useSize('laptop');
  await w.next('Serving for Cie');
  await expect(w.storyCard('Serving for Cie')).toContainText('Customers served1');
  await expect(w.storyCard('Serving for Cie')).not.toContainText(/1st|of 1/);
  await w.next('Archetype');
  await expect(w.storyCard('Archetype')).toContainText('Bartender');
  await w.next('Summary');
  const summary = w.storyCard('Summary');
  await expect(summary).toContainText('Bram');
  await expect(summary).toContainText('2027');
  await expect(summary).toContainText('Bartender');
  await expect(summary).not.toContainText(/€|Purchases/);

  await w.openWrapped();
  expect(await w.cardLabels()).toEqual(['Welcome', 'Serving for BAC', 'Serving for Cie', 'Archetype', 'Summary']);
});

test('S5: The archetype follows the first rule that fits', async ({ wrapped: w }) => {
  const carlUser = await member(w, carl, 'Carl');
  const danaUser = await member(w, dana, 'Dana');
  const days = ['01', '08', '15', '22'];
  await w.sell([
    ...days.map((day, index) => purchase(carl, `2027-03-${day}T${10 + (index % 2)}:30:00+01:00`, 1)),
    ...days.map((day, index): WrappedSale => ({
      organ: 'BAC',
      buyer: dana,
      at: `2027-03-${day}T21:00:00+01:00`,
      items: [{ product: index === 0 ? 'Beer' : 'Cola', amount: 1 }],
    })),
  ]);
  await w.nightlyRun();

  await w.signIn(carlUser);
  await w.openWrapped();
  expect(await w.cardLabels()).toContain('Archetype');
  await w.button('Previous').click();
  await expect(w.storyCard('Archetype')).toContainText('Driver');
  await expect(w.storyCard('Archetype')).toContainText('Nothing you bought had alcohol in it.');
  await w.pause();
  await w.useSize('phone');
  await w.proofWithoutMovingOn('wrapped-s5-driver');
  await w.useSize('laptop');

  await w.signIn(danaUser);
  await w.openWrapped();
  await w.cardLabels();
  await w.button('Previous').click();
  await expect(w.storyCard('Archetype')).toContainText('All-rounder');
  await expect(w.storyCard('Archetype')).toContainText('no single habit stands out');
});

test('S6: A member shares a picture of their year', async ({ wrapped: w, page }) => {
  const user = await member(w, anna, 'Anna');
  await scenario.arrangeUserFine({ email: anna, debtCents: 2000, fineCents: 500 });
  await w.dateFines(anna, '2027-06-01T12:00:00+02:00');
  const beers = (day: string, amount: number): WrappedSale => ({
    organ: 'BAC',
    buyer: anna,
    at: `${day}T21:00:00+01:00`,
    items: [{ product: 'Beer', amount }],
  });
  await w.sell([
    beers('2027-01-07', 80),
    beers('2027-01-14', 80),
    beers('2027-01-21', 90),
    { organ: 'BAC', buyer: anna, at: '2027-02-01T21:00:00+01:00', items: [{ product: 'Cola', amount: 40 }, { product: 'Toastie', amount: 1 }] },
  ]);
  await w.nightlyRun();
  expect((await w.stored(anna)).wrapped).toMatchObject([{ totalSpentCents: 31_240, fineCount: 1 }]);

  const facts = ['Anna', '2027', 'Purist', 'Spent', '€312.40', 'Purchases', '4', 'Favourite', 'Beer', 'Favourite day', 'Thursday'];
  await w.probeSharing({ shareSheet: 'accepts' });
  await w.signIn(user);
  const requests = w.recordApiRequests();
  await w.openWrapped();
  await w.cardLabels();
  for (const fact of facts) await expect(w.storyCard('Summary')).toContainText(fact);
  await expect(w.storyCard('Summary')).not.toContainText(/Jansen|fine|top-up/i);
  await w.share();
  await expect.poll(async () => (await w.probe()).shared).toEqual([
    { keys: ['files'], files: [{ name: 'sudosos-wrapped-2027.png', type: 'image/png', size: expect.any(Number) }] },
  ]);
  expect([...new Set((await w.probe()).drawnTexts)].sort()).toEqual([...facts, 'SudoSOS Wrapped'].sort());
  requests.stop();
  expect(requests.requests.filter((request) => !request.startsWith('GET'))).toEqual([`POST /users/${user.id}/wrapped`]);
  await w.useSize('phone');
  await w.proofWithoutMovingOn('wrapped-s6-summary');
  await w.useSize('laptop');

  await w.probeSharing({ shareSheet: 'closed' });
  await page.reload();
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await w.share();
  await expect.poll(async () => (await w.probe()).shared).toHaveLength(1);
  await expect(w.storyCard('Summary')).toBeVisible();
  await expect(w.errorAlert()).toHaveCount(0);
  expect(downloads).toBe(0);

  await w.probeSharing({ shareSheet: 'missing' });
  await page.reload();
  const download = await w.shareAsDownload();
  expect(download.suggestedFilename()).toBe('sudosos-wrapped-2027.png');
  await download.saveAs(path.join(getVerifyEnv().proofDir, 'screenshots', 'wrapped-s6-shared-picture.png'));
});

test('S7: A year without activity gets one friendly card', async ({ wrapped: w, page }) => {
  const user = await member(w, eva, 'Eva');
  await w.nightlyRun();
  await w.signIn(user);
  await w.openWrapped();
  await expect(w.deck()).toContainText('It was a quiet year');
  await expect(w.deck()).toContainText('no purchases on your account in 2027');
  await expect(w.deck()).not.toContainText(/€|Top \d|archetype/i);
  await expect(page.getByRole('button')).toHaveText(['']);
  await expect(w.button('Close')).toBeVisible();
  await w.useSize('phone');
  await w.proofWithoutMovingOn('wrapped-s7-quiet-year');
  await w.useSize('laptop');
  expect((await w.stored(eva)).wrapped).toMatchObject([{ year: 2027, transactionCount: 0 }]);
});

test('S8: Without consent or an active account the page explains why', async ({ wrapped: w, page }) => {
  const finnUser = await member(w, finn, 'Finn');
  const gwenUser = await member(w, gwen, 'Gwen');
  await w.sell([purchase(finn, '2027-03-04T20:00:00+01:00'), purchase(gwen, '2026-03-04T20:00:00+01:00')]);
  await w.nightlyRun(2026);
  await w.changeAccount(gwen, { active: false });
  await w.nightlyRun();

  await w.signIn(finnUser);
  await w.openFromMenu();
  await expect(w.storyCard('Welcome')).toBeVisible();
  await w.button('Close').click();
  await expect(w.announcement()).toBeVisible();
  await w.openFromMenu('Profile');
  await w.loaded();
  await w.openSetting('Data use');
  await w.consentSwitch().click();
  await w.saveConsent(() => w.consentDialog().getByRole('button', { name: 'Stop', exact: true }).click());
  expect((await w.stored(finn)).wrapped).toEqual([]);

  await w.openFromMenu();
  await expect(w.deck()).toContainText('Wrapped needs your permission');
  await expect(w.storyCard('Welcome')).toHaveCount(0);
  await w.useSize('phone');
  await w.proofWithoutMovingOn('wrapped-s8-needs-permission');
  await w.useSize('laptop');
  expect((await w.stored(finn)).wrapped).toEqual([]);
  await w.link('Go to your profile').click();
  await w.loaded();
  await w.link('SudoSOS').first().click();
  await expect(page.getByTestId('balance')).toBeVisible();
  await expect(page.getByText(ANNOUNCEMENT)).toHaveCount(0);
  await w.openFromMenu('Profile');
  await w.openSetting('Data use');
  await w.saveConsent(() => w.consentSwitch().click());
  await w.openFromMenu();
  await expect(w.storyCard('Welcome')).toContainText('Your 2027');
  expect(await w.stored(finn)).toMatchObject({ wrapped: [{ year: 2027 }], madeOnTheSpot: 1 });

  await w.signIn(gwenUser);
  await expect(page.getByTestId('balance')).toBeVisible();
  await w.openMenu();
  await expect(w.wrappedMenuItem()).toBeVisible();
  await expect(page.getByText(ANNOUNCEMENT)).toHaveCount(0);
  await w.wrappedMenuItem().click();
  await expect(w.deck()).toContainText('Wrapped is only for active accounts');
  await expect(w.deck()).not.toContainText('2026');
});

test('S9: While Wrapped is off, the wallet does not mention it', async ({ wrapped: w, page }) => {
  const annaUser = await member(w, anna, 'Anna');
  const dirkUser = await member(w, dirk, 'Dirk');
  await w.sell([purchase(anna, '2027-03-04T20:00:00+01:00'), purchase(dirk, '2027-03-04T21:00:00+01:00')]);
  await w.changeAccount(dirk, { dataUse: false });
  await w.nightlyRun();
  await w.changeAccount(dirk, { dataUse: true });
  await scenario.setWrappedEnabled(false);

  const recorded = w.recordApiRequests();
  for (const user of [annaUser, dirkUser]) {
    await w.signIn(user);
    await w.openMenu();
    await expect(w.menuItem('Profile')).toBeVisible();
    await expect(page.getByText(/Wrapped/)).toHaveCount(0);
    await w.openWrapped();
    await expect(w.deck()).toContainText('Wrapped is not available right now');
    await expect(w.deck()).not.toContainText(/ready/);
  }
  await page.waitForLoadState('networkidle');
  recorded.stop();
  expect([...new Set(wrappedRequests(recorded.requests))]).toEqual(['GET /server-settings/wrapped-enabled']);
  expect((await w.stored(dirk)).wrapped).toEqual([]);
});

test('S10: A failed request can be tried again', async ({ wrapped: w, page }) => {
  const user = await member(w, anna, 'Anna');
  await w.sell([purchase(anna, '2027-03-04T20:00:00+01:00')]);
  await w.signIn(user);
  await page.route('**/api/v1/users/*/wrapped', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 500, json: {} }) : route.continue(),
  );
  await w.openWrapped();
  await expect(w.errorAlert()).toContainText('Your Wrapped could not be loaded', { timeout: 15_000 });
  await expect(w.deck()).not.toContainText(/permission|available/);
  await w.useSize('phone');
  await w.proofWithoutMovingOn('wrapped-s10-failed');
  await w.useSize('laptop');
  await page.unroute('**/api/v1/users/*/wrapped');
  await w.button('Try again').click();
  await expect(w.storyCard('Welcome')).toBeVisible();
  expect((await w.stored(anna)).wrapped).toHaveLength(1);

  await scenario.setMaintenance(true);
  await page.reload();
  await expect(page.getByText('SudoSOS is in maintenance')).toBeVisible();
  await expect(w.deck()).toHaveCount(0);
});
