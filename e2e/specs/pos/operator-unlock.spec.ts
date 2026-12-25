import { expect, test, type Browser, type Page } from '@playwright/test';
import { UnlockDriver } from '../../drivers/operator-unlock-driver';
import {
  displayedAs,
  PairingPhoneDriver,
} from '../../drivers/till-pairing-drivers';
import { getVerifyEnv, scenario } from '../../fixtures/scenario';

const RECOVERY = { timeout: 25_000 };

async function arrangeOrganAndTill(
  story: string,
  opts: { tillName?: string; organName?: string; selfService?: boolean } = {},
) {
  const organName = opts.organName ?? `${story} Borrelcommissie`;
  const tillName = opts.tillName ?? `${story} Bar`;
  const { organ } = await scenario.arrangeCatalogOrgan({ name: organName });
  const { pos } = await scenario.arrangePos({
    name: tillName,
    organName: organ.firstName,
    useAuthentication: opts.selfService ?? true,
  });
  return { id: pos.id, name: pos.name, owner: organ.firstName };
}

async function arrangeMemberWithPin(
  story: string,
  opts: {
    firstName?: string;
    memberId: number;
    pin?: string;
    organName?: string;
    inactive?: boolean;
    skipTos?: boolean;
  },
) {
  const firstName = opts.firstName ?? 'Anna';
  const email = `unlock-${story.toLowerCase()}-${firstName.toLowerCase()}-${opts.memberId}@sudosos.test`;
  const { user } = await scenario.arrangeUser({
    email,
    firstName,
    lastName: 'Member',
    type: 'MEMBER',
    pin: opts.pin ?? '2468',
    inactive: opts.inactive,
    skipTos: opts.skipTos,
  });
  await scenario.profileMember({ email, memberId: opts.memberId });
  if (opts.organName) await scenario.arrangeOrganMember({ email, organName: opts.organName });
  return { ...user, email, pin: opts.pin ?? '2468', memberId: opts.memberId, fullName: `${firstName} Member` };
}

async function openPairedTill(page: Page, posId: number) {
  const { token } = await scenario.arrangeTillToken({ posId });
  const driver = new UnlockDriver(page);
  await driver.holdToken(token);
  return { token, driver };
}

async function openPhone(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    hasTouch: true,
  });
  const page = await context.newPage();
  return { phone: new PairingPhoneDriver(page), context };
}

function recordDetailedTraffic(page: Page) {
  const entries: Array<{
    method: string;
    path: string;
    authorization: string | undefined;
    status?: number;
  }> = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (!pathname.startsWith('/api/v1/')) return;
    entries.push({
      method: request.method(),
      path: pathname.slice('/api/v1'.length),
      authorization: request.headers().authorization,
    });
  });
  page.on('response', (response) => {
    const { pathname } = new URL(response.url());
    if (!pathname.startsWith('/api/v1/')) return;
    const match = [...entries]
      .reverse()
      .find(
        (entry) =>
          entry.status === undefined &&
          entry.method === response.request().method() &&
          entry.path === pathname.slice('/api/v1'.length),
      );
    if (match) match.status = response.status();
  });
  return entries;
}

test.describe('pos/operator-unlock', () => {
  test.describe.configure({ timeout: 90_000 });

  test.beforeEach(async () => {
    await scenario.reset();
  });

  test('S1: a member unlocks the till with their number and PIN', async ({ page }, testInfo) => {
    const till = await arrangeOrganAndTill('S1');
    const anna = await arrangeMemberWithPin('S1', { memberId: 12345, organName: till.owner });
    const { driver } = await openPairedTill(page, till.id);
    const traffic = recordDetailedTraffic(page);

    await driver.open();
    await driver.expectLocked(till.name);
    const tillToken = (await driver.storedToken())!.token;
    await driver.saveProof(`operator-unlock-s1-locked-${testInfo.project.name}`);

    const beforeBoxes = await driver.keyBoxes();
    const [signInResponse] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/member/pin')),
      (async () => {
        await driver.tap('12345');
        const midBoxes = await driver.keyBoxes();
        expect(midBoxes).toEqual(beforeBoxes);
        await driver.tap('2468');
      })(),
    ]);

    expect(signInResponse.status()).toBe(200);
    const signInBody = (await signInResponse.json()) as { token: string };
    await driver.expectSignedIn(anna.fullName);
    await driver.saveProof(`operator-unlock-s1-signed-in-${testInfo.project.name}`);

    const memberPinCalls = traffic.filter((entry) => entry.path === '/authentication/member/pin');
    expect(memberPinCalls).toHaveLength(1);
    expect(memberPinCalls[0]?.authorization).toBe(`Bearer ${tillToken}`);

    expect((await driver.storedToken())?.token).toBe(tillToken);
    const snapshot = await driver.storageSnapshot();
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain(signInBody.token);
    expect(serialized).not.toContain(anna.pin);
  });

  test('S2: someone without a member number unlocks the till with E', async ({ page }) => {
    const till = await arrangeOrganAndTill('S2');
    const { user: external } = await scenario.arrangeUser({
      email: 'unlock-s2-external@sudosos.test',
      firstName: 'Eva',
      lastName: 'Guest',
      type: 'LOCAL_USER',
      pin: '1357',
    });
    expect(external.id).toBeLessThan(10_000);
    await arrangeMemberWithPin('S2', {
      firstName: 'Milo',
      memberId: external.id,
      pin: '1357',
    });

    const { driver } = await openPairedTill(page, till.id);
    const traffic = recordDetailedTraffic(page);

    await driver.open();
    await driver.expectLocked(till.name);

    const [response] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/pin')),
      driver.tap(`E${external.id}>1357`),
    ]);
    expect(response.status()).toBe(200);
    await driver.expectSignedIn('Eva Guest');
    expect(traffic.some((entry) => entry.path === '/authentication/member/pin')).toBe(false);
  });

  test('S3: a wrong number or PIN can be tried again at once', async ({ page }) => {
    const till = await arrangeOrganAndTill('S3');
    const anna = await arrangeMemberWithPin('S3', { memberId: 12346, pin: '2468' });
    const { driver } = await openPairedTill(page, till.id);

    await driver.open();
    await driver.expectLocked(till.name);
    const tillToken = (await driver.storedToken())!.token;

    const [wrongPin] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/member/pin')),
      driver.tap('123469999'),
    ]);
    expect(wrongPin.status()).toBe(401);
    await expect(driver.text('Number or PIN is wrong')).toBeVisible();
    await expect(driver.numberValue()).toHaveText('12346');

    const [rightPin] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/member/pin')),
      driver.tap('2468'),
    ]);
    expect(rightPin.status()).toBe(200);
    await driver.expectSignedIn(anna.fullName);

    await page.getByRole('button', { name: 'Sign out' }).click();
    await driver.expectLocked(till.name);

    const [unknown] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/member/pin')),
      driver.tap('399992468'),
    ]);
    expect(unknown.status()).toBe(401);
    await expect(driver.text('Number or PIN is wrong')).toBeVisible();
    expect((await driver.storedToken())?.token).toBe(tillToken);
  });

  test('S4: a member unlocks the till with their card', async ({ page }) => {
    const till = await arrangeOrganAndTill('S4');
    const anna = await arrangeMemberWithPin('S4', { memberId: 12347 });
    await scenario.profileNfc({ email: anna.email, code: '04e1a9' });
    const { driver } = await openPairedTill(page, till.id);

    await driver.open();
    await driver.expectLocked(till.name);

    const [okResponse] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/nfc')),
      driver.tapCard('04e1a9'),
    ]);
    expect(okResponse.status()).toBe(200);
    expect(okResponse.request().postDataJSON()).toMatchObject({ nfcCode: '04e1a9', posId: till.id });
    await driver.expectSignedIn(anna.fullName);

    await page.getByRole('button', { name: 'Sign out' }).click();
    await driver.expectLocked(till.name);
    await expect(driver.numberValue()).toHaveText('');

    const [badResponse] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/nfc')),
      driver.tapCard('deadbeef'),
    ]);
    expect(badResponse.status()).toBe(401);
    await expect(
      driver.text('This card is not linked. Sign in with your PIN, then link it with the card button.'),
    ).toBeVisible();
    await expect(driver.numberValue()).toHaveText('');
  });

  test('S5: a member links a card at the till', async ({ page }) => {
    const till = await arrangeOrganAndTill('S5');
    const anna = await arrangeMemberWithPin('S5', { memberId: 12348, pin: '2468' });
    const bob = await arrangeMemberWithPin('S5', {
      firstName: 'Bob',
      memberId: 12349,
      pin: '1111',
    });
    await scenario.profileNfc({ email: anna.email, code: 'oldcard01' });
    const { token: tillToken, driver } = await openPairedTill(page, till.id);

    await driver.open();
    await driver.expectLocked(till.name);
    await driver.tap('123482468');
    await driver.expectSignedIn(anna.fullName);

    await driver.openLinkCard();
    await expect(
      driver.text('Tap your new card. A card you linked before stops working.'),
    ).toBeVisible();

    const [linkOk] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith(`/api/v1/users/${anna.id}/authenticators/nfc`)),
      driver.tapCard('newcard02'),
    ]);
    expect(linkOk.status()).toBe(204);
    expect(linkOk.request().headers().authorization).not.toBe(`Bearer ${tillToken}`);
    await expect(driver.text('Card linked')).toBeVisible();

    await driver.dialog().getByRole('button', { name: 'Close' }).first().click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await driver.expectLocked(till.name);

    await driver.tapCard('oldcard01');
    await expect(
      driver.text('This card is not linked. Sign in with your PIN, then link it with the card button.'),
    ).toBeVisible();

    await driver.tapCard('newcard02');
    await driver.expectSignedIn(anna.fullName);
    await page.getByRole('button', { name: 'Sign out' }).click();

    await driver.tap('123491111');
    await driver.expectSignedIn(bob.fullName);
    await driver.openLinkCard();

    const [linkDup] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith(`/api/v1/users/${bob.id}/authenticators/nfc`)),
      driver.tapCard('newcard02'),
    ]);
    expect(linkDup.status()).toBe(409);
    expect(await linkDup.json()).toMatchObject({ code: 'NFC_ALREADY_IN_USE' });
    await expect(driver.text('This card is already in use.')).toBeVisible();
  });

  test('S6: a till that nobody touches locks itself', async ({ page }) => {
    const till = await arrangeOrganAndTill('S6');
    const anna = await arrangeMemberWithPin('S6', { memberId: 12350 });
    const { driver } = await openPairedTill(page, till.id);
    const traffic = recordDetailedTraffic(page);

    await page.clock.install();
    await driver.open();
    await driver.expectLocked(till.name);
    const historyLengthBefore = await page.evaluate(() => window.history.length);

    const [signIn] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/member/pin')),
      driver.tap('123502468'),
    ]);
    const annaToken = ((await signIn.json()) as { token: string }).token;
    await driver.expectSignedIn(anna.fullName);

    const scroll = () =>
      page.evaluate(() => {
        window.dispatchEvent(new Event('scroll', { bubbles: true }));
      });
    await page.clock.fastForward(21_000);
    await driver.expectSignsOutIn(/in [6-9] seconds$/);
    await scroll();
    await driver.expectSignsOutIn(/in (2[6-9]|30) seconds$/);

    await scroll();
    await page.clock.fastForward(29_000);
    await driver.expectSignedIn(anna.fullName);

    await scroll();
    await page.clock.fastForward(29_000);
    await driver.expectSignedIn(anna.fullName);

    await page.clock.fastForward(2_000);
    await driver.expectLocked(till.name);
    await expect(driver.text(anna.fullName)).toHaveCount(0);

    const countAtLock = traffic.length;
    expect(await page.evaluate(() => window.history.length)).toBe(historyLengthBefore);
    await page.goBack().catch(() => undefined);
    await expect(driver.text(anna.fullName)).toHaveCount(0);
    const afterLock = traffic.slice(countAtLock);
    expect(afterLock.filter((entry) => entry.authorization === `Bearer ${annaToken}`)).toEqual([]);
  });

  test('S7: someone who cannot buy is told why', async ({ page }, testInfo) => {
    const till = await arrangeOrganAndTill('S7');
    await arrangeMemberWithPin('S7', {
      firstName: 'Ina',
      memberId: 12351,
      inactive: true,
    });
    await arrangeMemberWithPin('S7', {
      firstName: 'Tessa',
      memberId: 12352,
      skipTos: true,
    });
    const { driver } = await openPairedTill(page, till.id);
    const traffic = recordDetailedTraffic(page);

    await driver.open();
    await driver.expectLocked(till.name);

    const [inaRes] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/member/pin')),
      driver.tap('123512468'),
    ]);
    expect(inaRes.status()).toBe(200);
    const inaToken = ((await inaRes.json()) as { token: string }).token;
    await expect(
      driver.text(
        'Your account is not active, so you cannot buy here. Contact the board if this is wrong.',
      ),
    ).toBeVisible();
    await driver.saveProof(`operator-unlock-s7-inactive-${testInfo.project.name}`);
    await driver.dialog().getByRole('button', { name: 'Close' }).click();
    await expect(driver.dialog()).toHaveCount(0);
    expect(traffic.filter((entry) => entry.authorization === `Bearer ${inaToken}`)).toEqual([]);

    const [tessaRes] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/member/pin')),
      driver.tap('123522468'),
    ]);
    expect(tessaRes.status()).toBe(200);
    const tessaToken = ((await tessaRes.json()) as { token: string }).token;
    await expect(
      driver.text('Accept the terms of service on the website first. Then sign in here again.'),
    ).toBeVisible();
    await driver.dialog().getByRole('button', { name: 'Close' }).click();
    await expect(driver.dialog()).toHaveCount(0);
    expect(traffic.filter((entry) => entry.authorization === `Bearer ${tessaToken}`)).toEqual([]);
  });

  test('S8: an organ member switches the till with only a PIN', async ({ page }, testInfo) => {
    const bar = await arrangeOrganAndTill('S8', { tillName: 'S8 Bar', organName: 'S8 Borrelcommissie' });
    const terrace = await arrangeOrganAndTill('S8T', {
      tillName: 'S8 Terrace',
      organName: 'S8 Terrascommissie',
    });
    const cafe = await arrangeOrganAndTill('S8C', {
      tillName: 'S8 Cafe',
      organName: 'S8 Cafecommissie',
    });
    const anna = await arrangeMemberWithPin('S8', { memberId: 12353, organName: bar.owner });
    await scenario.arrangeOrganMember({ email: anna.email, organName: terrace.owner });

    const { driver } = await openPairedTill(page, bar.id);
    await driver.open();
    await driver.expectLocked(bar.name);

    const [signInRes] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/member/pin')),
      driver.tap('123532468'),
    ]);
    const annaToken = ((await signInRes.json()) as { token: string }).token;
    await driver.expectSignedIn(anna.fullName);

    await driver.openSettings();
    await expect(driver.dialog().getByRole('button', { name: /S8 Bar/ })).toBeDisabled();
    await expect(driver.dialog().getByRole('button', { name: 'S8 Terrace' })).toBeEnabled();
    await expect(driver.dialog().getByRole('button', { name: 'S8 Cafe' })).toHaveCount(0);
    await driver.saveProof(`operator-unlock-s8-settings-${testInfo.project.name}`);

    const [switchRes] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith(`/api/v1/authentication/points-of-sale/${terrace.id}`)),
      driver.dialog().getByRole('button', { name: 'S8 Terrace' }).click(),
    ]);
    expect(switchRes.status()).toBe(200);
    expect(switchRes.request().headers().authorization).toBe(`Bearer ${annaToken}`);

    await driver.expectLocked(terrace.name);
    await page.reload();
    await driver.expectLocked(terrace.name);

    const audit = await scenario.inspectTillPairAudit(terrace.id);
    expect(audit.entries).toContainEqual(
      expect.objectContaining({
        actorId: anna.id,
        changes: expect.objectContaining({
          method: 'token_exchange',
          authenticatedAtPointOfSaleId: bar.id,
        }),
      }),
    );

    const forbidden = await fetch(
      `${getVerifyEnv().backendUrl}/authentication/points-of-sale/${cafe.id}`,
      { headers: { Authorization: `Bearer ${annaToken}` } },
    );
    expect(forbidden.status).toBe(403);
  });

  test('S9: an organ member unpairs the till', async ({ page }) => {
    const bar = await arrangeOrganAndTill('S9');
    const anna = await arrangeMemberWithPin('S9', { memberId: 12354, organName: bar.owner });
    const outsider = await arrangeMemberWithPin('S9', {
      firstName: 'Olaf',
      memberId: 12355,
      pin: '1111',
    });
    const { token: secondDeviceToken } = await scenario.arrangeTillToken({ posId: bar.id });
    const { driver } = await openPairedTill(page, bar.id);

    await driver.open();
    await driver.expectLocked(bar.name);

    await driver.tap('123551111');
    await driver.expectSignedIn(outsider.fullName);
    await driver.openSettings();
    await expect(driver.text('You have no tills to manage')).toBeVisible();
    await driver.dialog().getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();

    await driver.tap('123542468');
    await driver.expectSignedIn(anna.fullName);
    await driver.openSettings();
    await driver.dialog().getByRole('button', { name: 'Unpair this till' }).click();
    await expect(
      driver.text('This till stops working until someone pairs it again with a phone.'),
    ).toBeVisible();

    const [pairing] = await Promise.all([
      driver.nextPairing(),
      driver.dialog().getByRole('button', { name: 'Unpair this till' }).click(),
    ]);
    await driver.expectCode(pairing);
    await expect(driver.lostPairing()).toHaveCount(0);
    expect(await driver.storedToken()).toBeNull();

    const otherDevice = await fetch(`${getVerifyEnv().backendUrl}/points-of-sale/${bar.id}`, {
      headers: { Authorization: `Bearer ${secondDeviceToken}` },
    });
    expect(otherDevice.status).toBe(200);
  });

  test('S10: a cashier opens a staffed till once and it stays open', async ({
    page,
    browser,
  }, testInfo) => {
    const borrel = await arrangeOrganAndTill('S10', {
      tillName: 'S10 Borrel',
      selfService: false,
    });
    const anna = await arrangeMemberWithPin('S10', { memberId: 12356, organName: borrel.owner });
    await arrangeMemberWithPin('S10', {
      firstName: 'Olaf',
      memberId: 12357,
      pin: '1111',
    });

    const driver = new UnlockDriver(page);
    const { phone, context } = await openPhone(browser);
    const pairing = await driver.openUnpaired();

    const { pathname, search } = new URL(pairing.pairUrl);
    await phone.signInMock(anna.id, pathname + search);
    await phone.till(borrel.name).check();
    expect((await phone.submitCode(displayedAs(pairing.code))).status()).toBe(204);
    await expect(
      phone.message(`${borrel.name} is approved. Now sign in on the till to open it.`),
    ).toBeVisible();
    await context.close();

    await driver.expectLocked(borrel.name);
    const tillToken = (await driver.storedToken())?.token;
    expect(tillToken).toBeTruthy();

    await driver.tap('123571111');
    await expect(driver.text('You cannot ring up sales on this till.')).toBeVisible();
    await driver.dialog().getByRole('button', { name: 'Close' }).click();

    await page.clock.install();
    const traffic = recordDetailedTraffic(page);

    const [openRes] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/member/pin')),
      driver.tap('123562468'),
    ]);
    const annaToken = ((await openRes.json()) as { token: string }).token;
    await driver.expectStaffedOpen(borrel.name);
    await expect(page.getByRole('button', { name: 'Link card' })).toHaveCount(0);
    await driver.saveProof(`operator-unlock-s10-staffed-open-${testInfo.project.name}`);

    const [firstRenewal] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().endsWith('/api/v1/authentication/refresh-token') &&
          res.request().headers().authorization !== `Bearer ${tillToken}`,
      ),
      page.clock.fastForward(31 * 60_000),
    ]);
    expect(firstRenewal.status()).toBe(200);
    await page.clock.fastForward(90 * 60_000);
    await driver.expectStaffedOpen(borrel.name);

    await driver.openSettings();
    await expect(
      driver.dialog().getByRole('heading', { name: 'Sign in for settings', exact: true }),
    ).toBeVisible();
    const [settingsSignIn] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/member/pin')),
      driver.tap('123562468', driver.dialog()),
    ]);
    expect(settingsSignIn.status()).toBe(200);
    await expect(
      driver.dialog().getByRole('heading', { name: 'Settings', exact: true }),
    ).toBeVisible();

    await page.clock.fastForward(31_000);
    await expect(driver.dialog()).toHaveCount(0);
    await driver.expectStaffedOpen(borrel.name);

    expect((await driver.storedToken())?.token).toBe(tillToken);
    const snapshot = await driver.storageSnapshot();
    expect(JSON.stringify(snapshot)).not.toContain(annaToken);
    expect(
      traffic.some(
        (entry) =>
          entry.path === '/authentication/refresh-token' &&
          entry.authorization !== `Bearer ${tillToken}`,
      ),
    ).toBe(true);

    await page.reload();
    await driver.expectLocked(borrel.name);
  });

  test('S11: an interruption never leaves someone signed in', async ({ page }) => {
    const bar = await arrangeOrganAndTill('S11');
    const anna = await arrangeMemberWithPin('S11', { memberId: 12358, organName: bar.owner });
    const { driver } = await openPairedTill(page, bar.id);

    await page.clock.install();
    await driver.open();
    await driver.expectLocked(bar.name);
    const tillToken = (await driver.storedToken())!.token;
    await driver.tap('123582468');
    await driver.expectSignedIn(anna.fullName);

    await page.route('**/api/**', (route) => route.abort('connectionrefused'));
    await page.clock.fastForward(15_000);
    await expect(driver.heading('No connection')).toBeVisible(RECOVERY);
    await page.clock.fastForward(25_000);
    expect((await driver.storedToken())?.token).toBe(tillToken);

    await page.unroute('**/api/**');
    await page.clock.fastForward(15_000);
    await driver.expectLocked(bar.name);

    await driver.tap('123582468');
    await driver.expectSignedIn(anna.fullName);

    expect((await driver.storedToken())?.token).toBe(tillToken);
    const pairingPromise = driver.nextPairing();
    await scenario.unpairPos(bar.id);
    const [pairing] = await Promise.all([pairingPromise, page.clock.fastForward(61_000)]);
    const refusal = await page.request.get(
      `${getVerifyEnv().backendUrl}/authentication/refresh-token`,
      { headers: { Authorization: `Bearer ${tillToken}` } },
    );
    expect(refusal.status()).toBe(401);
    expect(await refusal.json()).toMatchObject({ code: 'INVALID_TOKEN' });
    await expect(driver.lostPairing()).toBeVisible();
    await driver.expectCode(pairing);
    expect(await driver.storedToken()).toBeNull();
  });

  test('S12: a full-size till rotates active banners and the tablet shows none', async ({
    page,
  }, testInfo) => {
    const prefix = `S12 ${testInfo.project.name} `;
    const till = await arrangeOrganAndTill(`S12-${testInfo.project.name}`);
    const arranged = await scenario.arrangePosBanners({ prefix });
    const first = arranged.banners.find((b) => b.name === `${prefix}first`)!;
    const second = arranged.banners.find((b) => b.name === `${prefix}second`)!;
    const { driver } = await openPairedTill(page, till.id);
    const traffic = recordDetailedTraffic(page);
    const imageRequests: string[] = [];
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith('/static/banners/')) imageRequests.push(pathname);
    });

    try {
      await page.clock.install();
      await driver.open();
      await driver.expectLocked(till.name);

      if (testInfo.project.name === 'pos-tablet') {
        await expect(driver.bannerStrip()).toHaveCount(0);
        expect(traffic.filter((entry) => entry.path === '/public/banners')).toEqual([]);
        return;
      }

      const beforeKeys = await driver.keyBoxes();
      await expect(driver.bannerStrip()).toBeVisible();
      const bannerImg = driver.bannerStrip().locator('img');
      await expect(bannerImg).toHaveAttribute('alt', first.name);
      await expect(bannerImg).toHaveAttribute('src', `/static/banners/${first.image}`);
      await driver.saveProof(`operator-unlock-s12-banner-${testInfo.project.name}`);

      await page.clock.fastForward(5_100);
      await expect(bannerImg).toHaveAttribute('alt', second.name);
      await expect(bannerImg).toHaveAttribute('src', `/static/banners/${second.image}`);

      await page.clock.fastForward(8_100);
      await expect(bannerImg).toHaveAttribute('alt', first.name);

      expect(await driver.keyBoxes()).toEqual(beforeKeys);
      const bannerCalls = traffic.filter((entry) => entry.path === '/public/banners');
      expect(bannerCalls.length).toBeGreaterThanOrEqual(1);
      for (const call of bannerCalls) {
        expect(call.authorization).toBeUndefined();
      }
      expect(imageRequests).toContain(`/static/banners/${first.image}`);
      expect(imageRequests).toContain(`/static/banners/${second.image}`);
    } finally {
      await scenario.cleanupBanners(prefix);
    }
  });

  test('Home till: long-press developer options sets home till and ?home=1 returns after a borrel switch', async ({
    page,
  }) => {
    const bar = await arrangeOrganAndTill('Home', {
      organName: 'Home Borrelcommissie',
      tillName: 'Bar',
      selfService: true,
    });
    const { pos: borrel } = await scenario.arrangePos({
      name: 'Borrel',
      organName: bar.owner,
      useAuthentication: false,
    });
    const anna = await arrangeMemberWithPin('Home', {
      memberId: 12359,
      organName: bar.owner,
    });
    const { driver } = await openPairedTill(page, bar.id);

    const longPressSettings = async () => {
      const settingsBtn = page.getByRole('button', { name: 'Settings' });
      await expect(settingsBtn).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document
                .getAnimations()
                .filter(
                  ({ effect }) =>
                    !(
                      effect instanceof KeyframeEffect &&
                      effect.target?.closest('[data-proof-mask]')
                    ),
                ).length,
          ),
        )
        .toBe(0);
      await settingsBtn.hover();
      await page.mouse.down();
      await expect(driver.dialog()).toBeVisible();
      await page.mouse.up();
      await expect(driver.dialog()).toBeVisible();
    };

    await driver.open();
    await driver.expectLocked(bar.name);
    await driver.tap('123592468');
    await driver.expectSignedIn(anna.fullName);

    await longPressSettings();
    await expect(
      driver.dialog().getByRole('heading', { name: 'Developer options', exact: true }),
    ).toBeVisible();
    await driver.dialog().getByRole('button', { name: 'Set Bar as home till' }).click();
    await expect(driver.dialog().getByText('This till', { exact: true })).toBeVisible();
    await driver.dialog().getByRole('button', { name: 'Close' }).click();
    await expect(driver.dialog()).toHaveCount(0);

    await driver.openSettings();
    await Promise.all([
      page.waitForResponse((res) =>
        res.url().endsWith(`/api/v1/authentication/points-of-sale/${borrel.id}`),
      ),
      driver.dialog().getByRole('button', { name: 'Borrel' }).click(),
    ]);
    await driver.expectLocked(borrel.name);

    await driver.tap('123592468');
    await driver.expectStaffedOpen(borrel.name);

    await longPressSettings();
    await expect(
      driver.dialog().getByRole('heading', { name: 'Developer options', exact: true }),
    ).toBeVisible();
    const homeCard = driver.dialog().getByTestId('diagnostics-home-till');
    await expect(homeCard).toContainText('Home till');
    await expect(homeCard).toContainText(`Bar (#${bar.id})`);
    await expect(homeCard).toContainText('05:00');

    await page.goto(new URL('/?home=1', getVerifyEnv().posUrl).toString());
    await driver.expectLocked(bar.name);
    await expect(driver.heading('Recent sales')).toHaveCount(0);
    await expect(driver.text(anna.fullName)).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).searchParams.has('home')).toBe(false);
  });
});
