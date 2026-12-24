import { expect, test, type Browser, type Page } from '@playwright/test';
import { decodeJwt } from '../../drivers/session-drivers';
import {
  claimViaApi,
  confirmViaApi,
  createPairingViaApi,
  displayedAs,
  PAIRING_SESSIONS_PATH,
  PairingPhoneDriver,
  recordTraffic,
  TillDriver,
  tokenUserType,
  withExpiry,
  wrongCodeFor,
} from '../../drivers/till-pairing-drivers';
import { loginMockViaApi, scenario } from '../../fixtures/scenario';

const DAY_SECONDS = 24 * 60 * 60;
const RECOVERY = { timeout: 25_000 };
const WRONG_CODE = 'That code is wrong. Check the code on the till.';
const CODE_ENDED = 'This code no longer works. Use the new code on the till.';

function approved(till: string): string {
  return `${till} is approved. Check that the till shows it.`;
}

async function arrangeTill(story: string, till = 'Borrel', committee = 'Borrelcommissie') {
  const { organ } = await scenario.arrangeCatalogOrgan({ name: `${story} ${committee}` });
  const { pos } = await scenario.arrangePos({ name: `${story} ${till}`, organName: organ.firstName });
  return { id: pos.id, name: pos.name, owner: organ.firstName };
}

async function arrangeMember(story: string, firstName: string, organName?: string) {
  const { user } = await scenario.arrangeUser({
    email: `till-${story.toLowerCase()}-${firstName.toLowerCase()}@sudosos.test`,
    firstName,
    lastName: 'Member',
    type: 'MEMBER',
  });
  if (organName) await scenario.arrangeOrganMember({ email: user.email, organName });
  return user;
}

async function arrangePairedTill(story: string, page: Page, expiresInDays?: number) {
  const till = await arrangeTill(story);
  const { token } = await scenario.arrangeTillToken({ posId: till.id, expiresInDays });
  const driver = new TillDriver(page);
  await driver.holdToken(token);
  return { till, token, driver };
}

async function openPhone(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    hasTouch: true,
  });
  const page = await context.newPage();
  return { phone: new PairingPhoneDriver(page), traffic: recordTraffic(page), context };
}

function linkOf(pairUrl: string): string {
  const { pathname, search } = new URL(pairUrl);
  return pathname + search;
}

function startedPairings(requests: readonly string[]): number {
  return requests.filter((request) => request === `POST ${PAIRING_SESSIONS_PATH}`).length;
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

test.describe('pos/till-pairing', () => {
  test.describe.configure({ timeout: 90_000 });

  test.beforeAll(async () => {
    await scenario.reset();
  });

  test('S1: an organ member pairs a new till with their phone', async ({
    page,
    browser,
  }, testInfo) => {
    const till = await arrangeTill('S1');
    const anna = await arrangeMember('S1', 'Anna', till.owner);
    const screen = new TillDriver(page);
    const tillTraffic = recordTraffic(page);
    const { phone, traffic: phoneTraffic, context } = await openPhone(browser);

    const pairing = await screen.openUnpaired();
    const link = linkOf(pairing.pairUrl);
    expect(link).toBe(`/pair?session=${pairing.sessionId}`);
    expect(pairing.pairUrl).not.toContain(pairing.code);
    await expect(screen.lostPairing()).toHaveCount(0);
    await screen.saveProof(`till-pairing-s1-unpaired-${testInfo.project.name}`);

    await phone.open(link);
    await expect(phone.heading('Sign in to SudoSOS')).toBeVisible();
    expect(phone.pathname() + phone.search()).toBe(`/login?next=${encodeURIComponent(link)}`);
    const { token: annaToken } = await phone.signInMock(anna.id, link);

    await expect(phone.heading('Pair a till')).toBeVisible();
    await phone.till(till.name).check();
    await phone.saveProof(`till-pairing-s1-phone-${testInfo.project.name}`);
    const confirm = await phone.submitCode(displayedAs(pairing.code).toLowerCase());
    expect(confirm.status()).toBe(204);
    await expect(screen.heading(till.name)).toBeVisible({ timeout: 3_000 });
    await expect(phone.message(approved(till.name))).toBeVisible();
    await expect(screen.text(till.owner)).toBeVisible();
    await expect(screen.text('A cashier rings up')).toBeVisible();
    expect(screen.pageLoads()).toBe(1);
    await screen.saveProof(`till-pairing-s1-paired-${testInfo.project.name}`);
    await phone.saveProof(`till-pairing-s1-phone-approved-${testInfo.project.name}`);

    const stored = await screen.storedToken();
    expect(tokenUserType(stored?.token ?? '')).toBe('POINT_OF_SALE');
    expect(await screen.personalToken()).toBeNull();

    const tillAnswers = await tillTraffic.answers();
    expect(tillAnswers.some(({ body }) => body.includes('"token"'))).toBe(true);
    expect(tillAnswers.filter(({ body }) => body.includes(annaToken))).toEqual([]);
    const phoneBodies = (await phoneTraffic.answers()).map(({ body }) => body.toUpperCase());
    expect(phoneBodies.length).toBeGreaterThan(0);
    for (const secret of [pairing.code, displayedAs(pairing.code)]) {
      expect(phoneBodies.filter((body) => body.includes(secret))).toEqual([]);
    }

    const { session } = await scenario.inspectTillPairing(pairing.sessionId);
    expect(session).toMatchObject({
      status: 'APPROVED',
      pointOfSaleId: till.id,
      approvedById: anna.id,
    });
    const { pos } = await scenario.inspectPos(till.id);
    expect(pos.auditActions).toEqual(['point_of_sale.create', 'point_of_sale.pair']);
    expect(decodeJwt(stored?.token ?? '').user?.id).toBe(pos.user.id);
    await context.close();
  });

  test('S2: people only see the tills they may pair', async ({ browser }) => {
    const borrel = await arrangeTill('S2');
    const terrace = await arrangeTill('S2', 'Terrace', 'Terrascommissie');
    const anna = await arrangeMember('S2', 'Anna', borrel.owner);
    const outsider = await arrangeMember('S2', 'Olaf');
    const { user: admin } = await scenario.arrangeUser({
      email: 'till-s2-admin@sudosos.test',
      firstName: 'Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const pairing = await createPairingViaApi();

    const annas = await openPhone(browser);
    const { token: annaToken } = await annas.phone.signInMock(anna.id, '/pair');
    await expect(annas.phone.till(borrel.name)).toBeChecked();
    await expect(annas.phone.till(terrace.name)).toHaveCount(0);

    const admins = await openPhone(browser);
    await admins.phone.signInMock(admin.id, '/pair');
    await expect(admins.phone.tillsOf(borrel.owner)).toHaveCount(1);
    await expect(admins.phone.tillsOf(terrace.owner)).toHaveCount(1);
    await expect(admins.phone.till(borrel.name)).toBeVisible();
    await expect(admins.phone.till(terrace.name)).toBeVisible();

    const outsiders = await openPhone(browser);
    await outsiders.phone.signInMock(outsider.id, '/pair');
    await expect(outsiders.phone.message('You have no tills to pair')).toBeVisible();
    await expect(
      outsiders.phone.message(
        'Ask a member of the committee that owns the till, or the SudoSOS team.',
      ),
    ).toBeVisible();
    await expect(outsiders.phone.button('Pair till')).toHaveCount(0);

    for (const { traffic, context } of [annas, admins, outsiders]) {
      expect((await traffic.answers()).filter(({ status }) => status === 403)).toEqual([]);
      await context.close();
    }

    const refused = { code: pairing.code, pointOfSaleId: terrace.id, sessionId: pairing.sessionId };
    expect(await confirmViaApi(refused, annaToken)).toBe(403);
    expect((await scenario.inspectTillPairing(pairing.sessionId)).session).toMatchObject({
      status: 'PENDING',
      failedAttempts: 0,
      pointOfSaleId: null,
      approvedById: null,
    });
  });

  test('S3: a pairing link without the code on the screen pairs nothing', async ({ browser }) => {
    const till = await arrangeTill('S3');
    const anna = await arrangeMember('S3', 'Anna', till.owner);
    const pairing = await createPairingViaApi();
    const { phone, context } = await openPhone(browser);
    const { token } = await phone.signInMock(anna.id, linkOf(pairing.pairUrl));
    await phone.till(till.name).check();

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const response = await phone.submitCode(wrongCodeFor(pairing.code));
      expect(response.status()).toBe(400);
      await expect(phone.message(WRONG_CODE)).toBeVisible();
    }
    expect((await phone.submitCode(wrongCodeFor(pairing.code))).status()).toBe(410);
    await expect(phone.message(CODE_ENDED)).toBeVisible();
    expect((await phone.submitCode(pairing.code)).status()).toBe(410);
    await expect(phone.message(CODE_ENDED)).toBeVisible();
    await expect(phone.message(approved(till.name))).toHaveCount(0);
    await context.close();

    const right = { code: pairing.code, pointOfSaleId: till.id, sessionId: pairing.sessionId };
    expect(await confirmViaApi(right, token)).toBe(410);
    expect(await claimViaApi(pairing.sessionId, pairing.deviceSecret)).toBe(410);
    expect((await scenario.inspectTillPairing(pairing.sessionId)).session).toMatchObject({
      status: 'CLOSED',
      failedAttempts: 5,
      pointOfSaleId: null,
      approvedById: null,
    });

    const raced = await createPairingViaApi();
    const guess = {
      code: wrongCodeFor(raced.code),
      pointOfSaleId: till.id,
      sessionId: raced.sessionId,
    };
    const statuses = await Promise.all(Array.from({ length: 5 }, () => confirmViaApi(guess, token)));
    expect(statuses.sort((a, b) => a - b)).toEqual([400, 400, 400, 400, 410]);
    expect(await confirmViaApi({ ...guess, code: raced.code }, token)).toBe(410);
    expect((await scenario.inspectTillPairing(raced.sessionId)).session).toMatchObject({
      status: 'CLOSED',
      failedAttempts: 5,
    });
    expect((await scenario.inspectPos(till.id)).pos.auditActions).toEqual(['point_of_sale.create']);
  });

  test('S4: a till replaces an expired code by itself', async ({ page, browser }) => {
    const till = await arrangeTill('S4');
    const anna = await arrangeMember('S4', 'Anna', till.owner);
    const screen = new TillDriver(page);
    const first = await screen.openUnpaired();
    const { phone, context } = await openPhone(browser);
    await phone.signInMock(anna.id, linkOf(first.pairUrl));
    await phone.till(till.name).check();

    const [second] = await Promise.all([
      screen.nextPairing(),
      scenario.expireTillPairing(first.sessionId),
    ]);
    expect(second.sessionId).not.toBe(first.sessionId);
    expect(second.code).not.toBe(first.code);
    await screen.expectCode(second);
    expect(screen.pageLoads()).toBe(1);

    expect((await phone.submitCode(first.code)).status()).toBe(410);
    await expect(phone.message(CODE_ENDED)).toBeVisible();
    expect(await claimViaApi(first.sessionId, first.deviceSecret)).toBe(410);
    expect((await scenario.inspectTillPairing(first.sessionId)).session).toMatchObject({
      status: 'EXPIRED',
      pointOfSaleId: null,
    });

    expect((await phone.submitCode(second.code)).status()).toBe(204);
    await expect(phone.message(approved(till.name))).toBeVisible();
    await expect(screen.heading(till.name)).toBeVisible();
    await context.close();
  });

  test('S5: a paired till survives a restart', async ({ page }) => {
    const { till, token, driver } = await arrangePairedTill('S5', page, 2);
    const traffic = recordTraffic(page);
    const sawUnpairedScreen = await driver.watchForText('Pair this till');
    expect(decodeJwt(token).exp).toBeLessThan(nowSeconds() + 2 * DAY_SECONDS + 60);

    await driver.open();
    await expect(driver.heading(till.name)).toBeVisible();
    await expect(driver.text(till.owner)).toBeVisible();
    await expect
      .poll(async () => Number((await driver.storedToken())?.expires))
      .toBeGreaterThan(nowSeconds() + 14 * DAY_SECONDS - 300);
    expect(Number((await driver.storedToken())?.expires)).toBeLessThanOrEqual(
      nowSeconds() + 14 * DAY_SECONDS,
    );
    expect(await sawUnpairedScreen()).toBe(false);
    expect(startedPairings(traffic.requests)).toBe(0);
  });

  test('S6: a till that starts while the API is unreachable stays paired', async ({
    page,
  }, testInfo) => {
    const { till, token, driver } = await arrangePairedTill('S6', page);
    await page.route('**/api/**', (route) => route.abort('connectionrefused'));

    await driver.open();
    await expect(driver.heading('No connection')).toBeVisible(RECOVERY);
    expect((await driver.storedToken())?.token).toBe(token);
    await driver.saveProof(`till-pairing-s6-offline-${testInfo.project.name}`);

    await page.unroute('**/api/**');
    await expect(driver.heading(till.name)).toBeVisible(RECOVERY);
    expect(driver.pageLoads()).toBe(1);
    expect(tokenUserType((await driver.storedToken())?.token ?? '')).toBe('POINT_OF_SALE');
  });

  test('S7: maintenance pauses a till without unpairing it', async ({
    page,
    browser,
  }, testInfo) => {
    const { till, token, driver: paired } = await arrangePairedTill('S7', page);
    const context = await browser.newContext({ viewport: page.viewportSize() });
    const unpaired = new TillDriver(await context.newPage());

    await scenario.setMaintenance(true);
    try {
      await Promise.all([paired.open(), unpaired.open()]);
      await expect(paired.heading('SudoSOS is in maintenance')).toBeVisible(RECOVERY);
      await expect(unpaired.heading('SudoSOS is in maintenance')).toBeVisible(RECOVERY);
      await expect(unpaired.code()).toHaveCount(0);
      expect((await paired.storedToken())?.token).toBe(token);
      await paired.saveProof(`till-pairing-s7-maintenance-${testInfo.project.name}`);
    } finally {
      await scenario.setMaintenance(false);
    }

    await expect(paired.heading(till.name)).toBeVisible(RECOVERY);
    await expect(unpaired.heading('Pair this till')).toBeVisible(RECOVERY);
    await expect(unpaired.code()).toHaveText(/^\w{3}-\w{3}$/, RECOVERY);
    await expect(unpaired.lostPairing()).toHaveCount(0);
    expect([paired.pageLoads(), unpaired.pageLoads()]).toEqual([1, 1]);
    expect(tokenUserType((await paired.storedToken())?.token ?? '')).toBe('POINT_OF_SALE');
    await context.close();
  });

  test('S8: a till whose point of sale was deleted goes back to pairing', async ({
    page,
  }, testInfo) => {
    const { till, driver } = await arrangePairedTill('S8', page);
    const traffic = recordTraffic(page);
    await page.clock.install();
    await driver.open();
    await expect(driver.heading(till.name)).toBeVisible();

    await scenario.deletePos(till.id);
    const [refusal, pairing] = await Promise.all([
      page.waitForResponse((response) => response.url().endsWith(`/api/v1/points-of-sale/${till.id}`)),
      driver.nextPairing(),
      page.clock.fastForward(61_000),
    ]);
    expect(refusal.status()).toBe(401);
    expect(await refusal.json()).toMatchObject({ code: 'INVALID_TOKEN' });
    await expect(driver.lostPairing()).toBeVisible();
    await driver.expectCode(pairing);
    expect(await driver.storedToken()).toBeNull();
    expect(driver.pageLoads()).toBe(1);
    expect(startedPairings(traffic.requests)).toBe(1);
    await driver.saveProof(`till-pairing-s8-lost-${testInfo.project.name}`);
  });

  test('S9: a till that was off for longer than its token lasts asks to be paired again', async ({
    page,
  }) => {
    const { id } = await arrangeTill('S9');
    const { token } = await scenario.arrangeTillToken({ posId: id });
    const expired = withExpiry(token, nowSeconds() - DAY_SECONDS);
    const driver = new TillDriver(page);
    await driver.holdToken(expired);
    expect((await driver.storedToken())?.token).toBe(expired);
    const traffic = recordTraffic(page);

    await driver.openUnpaired();
    await expect(driver.lostPairing()).toBeVisible();
    await expect.poll(() => driver.storedToken()).toBeNull();
    expect(startedPairings(traffic.requests)).toBe(1);
    expect(traffic.authorizations).toEqual([]);
  });

  test('S10: a till still gets its token when the first answer is lost', async ({ page }) => {
    const till = await arrangeTill('S10');
    const anna = await arrangeMember('S10', 'Anna', till.owner);
    const { token } = await loginMockViaApi(anna.id);
    const claimUrl = '**/api/v1/authentication/till-pairing/sessions/*/claim';
    const answers: string[] = [];
    await page.route(claimUrl, async (route) => {
      const response = await route.fetch();
      if (response.status() === 200 && !answers.includes('lost')) {
        answers.push('lost');
        await route.abort('connectionreset');
        return;
      }
      if (response.status() === 200) answers.push('delivered');
      await route.fulfill({ response });
    });

    const screen = new TillDriver(page);
    const pairing = await screen.openUnpaired();
    const confirm = { code: pairing.code, pointOfSaleId: till.id, sessionId: pairing.sessionId };
    expect(await confirmViaApi(confirm, token)).toBe(204);
    expect(await claimViaApi(pairing.sessionId, 'not-the-secret-of-this-till')).toBe(403);

    await expect(screen.heading(till.name)).toBeVisible(RECOVERY);
    expect(answers).toEqual(['lost', 'delivered']);
    expect(screen.pageLoads()).toBe(1);
    expect((await scenario.inspectTillPairing(pairing.sessionId)).session).toMatchObject({
      status: 'APPROVED',
      failedAttempts: 0,
      pointOfSaleId: till.id,
      approvedById: anna.id,
    });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
});
