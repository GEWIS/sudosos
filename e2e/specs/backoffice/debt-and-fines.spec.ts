import { expect, test, type Page } from '@playwright/test';
import { BackofficeDebtAndFinesDriver } from '../../drivers/backoffice-debt-and-fines-driver';
import {
  getVerifyEnv,
  loginLocalViaApi,
  runScenario,
  scenario,
  type InspectedDebtResult,
} from '../../fixtures/scenario';

const TREASURER_PERMISSIONS = [
  ...['Fine', 'InactiveAdministrativeCost'].flatMap((entity) =>
    ['get', 'create', 'update', 'notify', 'delete'].map((action) => `${action}:all:${entity}:*`),
  ),
  'get:all:WriteOff:*',
  'create:all:WriteOff:*',
  'get:all:Balance:*',
];

const THIS_YEAR = new Date().getFullYear();
const LAST_YEAR = THIS_YEAR - 1;

function daysAgo(days: number, offsetMinutes = 0): string {
  return new Date(Date.now() - days * 86_400_000 + offsetMinutes * 60_000).toISOString();
}

function monthsAgo(months: number): string {
  const date = new Date();
  date.setMonth(date.getMonth() - months);
  return date.toISOString();
}

function email(name: string): string {
  return `df-${name.toLowerCase()}@sudosos.test`;
}

async function arrangeDebtor(
  name: string,
  balanceHistory: ReadonlyArray<readonly [at: string, cents: number]>,
  options: {
    type?: 'MEMBER' | 'LOCAL_USER' | 'INVOICE';
    inactive?: boolean;
    nfc?: boolean;
    deleted?: boolean;
  } = {},
) {
  const { type = 'MEMBER', ...rest } = options;
  const arranged = await scenario.arrangeDebtor({
    email: email(name),
    firstName: `Df${name}`,
    lastName: 'Tester',
    type,
    balanceHistory: balanceHistory.map(([at, cents]) => ({ at, cents })),
    ...rest,
  });
  return arranged.user;
}

async function arrangeTreasurer(balanceCents = 0) {
  const { user } = await scenario.arrangeUser({
    email: email('treasurer'),
    firstName: 'DfTreasurer',
    lastName: 'Tester',
    type: 'MEMBER',
    balanceCents,
  });
  await scenario.arrangeCustomRole({
    email: user.email,
    roleName: 'SudoSOS - BAC PM',
    permissions: TREASURER_PERMISSIONS,
  });
  return user;
}

async function api(token: string, method: string, path: string, body?: unknown) {
  return fetch(`${getVerifyEnv().backendUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function expectCode(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ code });
}

function costNotifications(debt: InspectedDebtResult): string[] {
  return debt.notifications.map(({ type }) => type).filter((type) => type.includes('InactiveAdministrativeCost'));
}

function sentCount(debt: InspectedDebtResult, type: string): number {
  return debt.notifications.filter((notification) => notification.type === type).length;
}

async function expectNoDrift(userId: number) {
  const result = await runScenario<{ ok: boolean }>([
    'verify-balances',
    '--user-id',
    String(userId),
  ]);
  expect(result.ok).toBe(true);
}

async function arrangeSecondRoundSet() {
  const previous = daysAgo(7);
  const before = daysAgo(10);
  const since = daysAgo(3);
  await scenario.arrangeFineRound({ at: previous, referenceDate: daysAgo(14) });
  const anna = await arrangeDebtor('Anna', [
    [before, -700],
    [since, -900],
  ]);
  const bram = await arrangeDebtor('Bram', [
    [before, -2499],
    [since, -3000],
  ]);
  const cas = await arrangeDebtor(
    'Cas',
    [
      [before, -6000],
      [since, -6100],
    ],
    { type: 'LOCAL_USER' },
  );
  const eva = await arrangeDebtor('Eva', [
    [before, 0],
    [since, -1200],
  ]);
  const gijs = await arrangeDebtor('Gijs', [
    [before, 850],
    [since, -600],
  ]);
  return { previous, anna, bram, cas, eva, gijs };
}

function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

async function reviewRound(driver: BackofficeDebtAndFinesDriver) {
  await driver.openReview();
  await driver.keepOnly('fine-round-fined', 'Df');
  await driver.keepOnly('fine-round-warned', 'Df');
}

async function previewPeriod(
  driver: BackofficeDebtAndFinesDriver,
  first: string,
  last: string,
  opener = 'Make report',
) {
  const dialog = driver.dialog(opener);
  if (!(await dialog.isVisible())) {
    await driver.card('debt-reports').getByRole('button', { name: opener, exact: true }).click();
  }
  await dialog.getByLabel('From', { exact: true }).fill(`${first}T00:00`);
  await dialog.getByLabel('Until', { exact: true }).fill(`${nextDay(last)}T00:00`);
  await dialog.getByRole('button', { name: 'Show figures', exact: true }).click();
  return dialog;
}

async function storePeriod(
  driver: BackofficeDebtAndFinesDriver,
  first: string,
  last: string,
  reference: string,
) {
  const dialog = await previewPeriod(driver, first, last);
  await expect(dialog.getByTestId('report-figures')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Reference' }).fill(reference);
  await dialog.getByRole('button', { name: 'Store report', exact: true }).click();
  return dialog;
}

async function expectReportPage(page: Page, prefix: 'SDS-FR' | 'SDS-IC') {
  const heading = page.getByRole('heading', { level: 1, name: new RegExp(`^${prefix}-\\d{4}$`) });
  await expect(heading).toBeVisible();
  return Number((await heading.innerText()).slice(-4));
}

test.describe('backoffice/debt-and-fines', () => {
  test.describe.configure({ timeout: 120_000 });

  test.beforeEach(async ({ page }) => {
    await scenario.reset();
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('S1: A treasurer finds who is in debt and the view survives a reload', async ({ page }) => {
    const treasurer = await arrangeTreasurer();
    await arrangeDebtor('Anna', [
      [daysAgo(20), -700],
      [daysAgo(3), -1140],
    ]);
    await scenario.arrangeFineRound({
      at: daysAgo(2),
      referenceDate: daysAgo(4),
      userEmails: [email('Anna')],
    });
    await arrangeDebtor('Bram', [[daysAgo(5), -310]]);
    await arrangeDebtor('Cas', [[daysAgo(5), -4800]], { type: 'LOCAL_USER', inactive: true });
    await arrangeDebtor('Dirk', [[daysAgo(5), 500]]);
    await arrangeDebtor('Ghost', [[daysAgo(5), -700]], { deleted: true });
    for (let index = 0; index < 4; index += 1) {
      await arrangeDebtor(`Extra${index}`, [[daysAgo(5), -200 - index]]);
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    const driver = new BackofficeDebtAndFinesDriver(page);
    const requests = driver.recordRequests();
    await driver.signInMock(treasurer.id, '/backoffice/');
    await driver.sidebarNav().getByRole('link', { name: 'Write-offs' }).click();
    await expect(driver.row('inactive-debtors', 'DfCas')).toContainText('-€48,00');
    await expect(driver.row('inactive-debtors', 'DfAnna')).toHaveCount(0);
    await driver.expectFitsWindow('inactive-debtors');
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s1-inactive-debtors.png');

    await driver.sidebarNav().getByRole('link', { name: 'Debt & fines' }).click();
    const list = driver.card('active-debtors');

    await expect(list.getByText('DfAnna Tester')).toBeVisible();
    const text = await list.innerText();
    expect(text.indexOf('DfAnna')).toBeLessThan(text.indexOf('DfBram'));
    for (const name of ['DfCas', 'DfDirk', 'DfGhost']) expect(text).not.toContain(name);
    await expect(driver.row('active-debtors', 'DfAnna')).toContainText('€1,00');
    await expect(driver.row('active-debtors', 'DfAnna')).toContainText('-€12,40');
    await expect(page.getByRole('button', { name: /^Write off debt/ })).toHaveCount(0);
    await driver.expectFitsWindow('active-debtors');
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s1-active-debtors.png');

    await driver.tab('Fine rounds').click();
    await expect(driver.card('fine-rounds').getByRole('row').nth(1)).toBeVisible();
    await expect(list).toHaveCount(0);
    await driver.expectFitsWindow('fine-rounds');
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s1-fine-rounds.png');
    await driver.tab('Active debtors').click();

    await page.getByRole('combobox', { name: 'Account type' }).click();
    await page.getByRole('option', { name: 'Local users', exact: true }).click();
    await expect(driver.row('active-debtors', 'DfAnna')).toHaveCount(0);
    await driver.button('Clear filters').click();
    await expect(driver.row('active-debtors', 'DfBram')).toBeVisible();
    await driver.button('Name').click();
    await expect(page).toHaveURL(/sort=name/);
    await expect(page.getByRole('columnheader', { name: 'Name', exact: true })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    await page.getByRole('searchbox', { name: 'Search by name' }).fill('tester dfbram');
    await expect(driver.row('active-debtors', 'DfAnna')).toHaveCount(0);
    await expect(driver.row('active-debtors', 'DfBram')).toBeVisible();
    await expect(driver.button('Email 1 debtor')).toBeEnabled();
    await driver.button('Clear filters').click();
    await page.getByRole('switch', { name: 'Hide debts under €5' }).click();
    await expect(driver.row('active-debtors', 'DfBram')).toHaveCount(0);
    await expect(driver.row('active-debtors', 'DfAnna')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s1-hide-small.png');
    await driver.button('Clear filters').click();
    await expect(driver.row('active-debtors', 'DfBram')).toBeVisible();
    await page.getByRole('switch', { name: 'Has unpaid fines' }).click();
    await expect(driver.row('active-debtors', 'DfBram')).toHaveCount(0);
    await expect(driver.row('active-debtors', 'DfAnna')).toBeVisible();

    await driver.openTab('Active debtors', '&type=MEMBER&pageSize=5');
    await expect(driver.card('active-debtors').getByText(/^Page 1 of/)).toBeVisible();
    await driver.card('active-debtors').getByRole('button', { name: 'Next' }).click();
    await expect(driver.card('active-debtors').getByText(/^Page 2 of/)).toBeVisible();
    await page.reload();
    await expect(driver.card('active-debtors').getByText(/^Page 2 of/)).toBeVisible();
    expect(Object.fromEntries(driver.searchParams())).toMatchObject({
      type: 'MEMBER',
      page: '2',
      pageSize: '5',
    });
    await page.goBack();
    await expect(driver.card('active-debtors').getByText(/^Page 1 of/)).toBeVisible();

    const lists = requests.filter(({ path }) => path === '/balances/all');
    expect(lists.length).toBeGreaterThan(0);
    for (const { searchParams } of lists) {
      expect(searchParams.get('maxBalance')).toBe('-1');
      expect(searchParams.get('orderBy')).toBe('amount');
      expect(searchParams.get('orderDirection')).toBe('ASC');
      expect(searchParams.getAll('userTypes')).not.toContain('INVOICE');
      expect(searchParams.getAll('userTypes').length).toBeGreaterThan(0);
    }
  });

  test('S2: A fine round fines people who stayed in debt and only warns people who are newly in debt', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer();
    const set = await arrangeSecondRoundSet();
    const unchanged = [
      [daysAgo(10), -1000],
      [daysAgo(3), -1000],
    ] as const;
    await arrangeDebtor('Finn', [
      [daysAgo(10), -1500],
      [daysAgo(3), -200],
    ]);
    await arrangeDebtor('Henk', unchanged, { inactive: true });
    await arrangeDebtor('Invoice', unchanged, { type: 'INVOICE' });
    const roundsBefore = await scenario.inspectFineRounds();

    const driver = new BackofficeDebtAndFinesDriver(page);
    const requests = driver.recordRequests();
    await driver.signInMock(treasurer.id);
    await driver.link('Start fine round').click();
    await reviewRound(driver);

    for (const [name, before, now, fine] of [
      ['DfAnna', '-€7,00', '-€9,00', '€1,00'],
      ['DfBram', '-€24,99', '-€30,00', '€4,00'],
      ['DfCas', '-€60,00', '-€61,00', '€5,00'],
    ] as const) {
      const row = driver.row('fine-round-fined', name);
      await expect(row).toContainText(before);
      await expect(row).toContainText(now);
      await expect(row.getByRole('cell').last()).toHaveText(fine);
    }
    await expect(driver.row('fine-round-warned', 'DfEva')).toContainText('-€12,00');
    await expect(driver.row('fine-round-warned', 'DfGijs')).toContainText('€8,50');
    await expect(driver.row('fine-round-warned', 'DfGijs')).toContainText('-€6,00');
    for (const name of ['DfFinn', 'DfHenk', 'DfInvoice']) {
      await expect(page.getByText(name)).toHaveCount(0);
    }
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s2-review.png');

    await driver.button('Continue').click();
    await expect(page.getByText('Fine 3 people €10,00 in total and warn 2 people')).toBeVisible();
    await driver.button('Hand out round').click();
    await expect(driver.heading(/^Fine round of/, { level: 1 })).toBeVisible();
    for (const name of ['DfAnna', 'DfBram', 'DfCas']) {
      await expect(driver.row('fine-round-fines', name)).toBeVisible();
    }
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s2-round.png');

    const posts = requests.filter(({ method }) => method === 'POST');
    expect(posts.map(({ path }) => path)).toEqual(['/fines/handouts', '/fines/notify']);
    expect((posts[0]!.body as { userIds: number[] }).userIds.sort()).toEqual(
      [set.anna.id, set.bram.id, set.cas.id].sort(),
    );
    expect((posts[1]!.body as { userIds: number[] }).userIds.sort()).toEqual(
      [set.eva.id, set.gijs.id].sort(),
    );

    const { rounds } = await scenario.inspectFineRounds();
    expect(rounds).toHaveLength(roundsBefore.rounds.length + 1);
    const round = rounds.reduce((newest, entry) => (entry.id > newest.id ? entry : newest));
    expect(round.createdBy?.id).toBe(treasurer.id);
    expect(Math.abs(Date.parse(round.referenceDate) - Date.parse(set.previous))).toBeLessThan(1000);
    expect(round.fines.map(({ amountCents }) => amountCents).sort()).toEqual([100, 400, 500]);
    expect(round.fines.map(({ referenceBalanceCents }) => referenceBalanceCents)).toEqual(
      expect.arrayContaining([-700, -2499, -6000]),
    );

    for (const [name, balance, fined, warned] of [
      ['Anna', -1000, 1, 0],
      ['Bram', -3400, 1, 0],
      ['Cas', -6600, 1, 0],
      ['Eva', -1200, 0, 1],
      ['Gijs', -600, 0, 1],
      ['Finn', -200, 0, 0],
      ['Henk', -1000, 0, 0],
      ['Invoice', -1000, 0, 0],
    ] as const) {
      const debt = await scenario.inspectDebt(email(name));
      expect(debt.balanceCents, name).toBe(balance);
      expect(sentCount(debt, 'UserGotFined'), name).toBe(fined);
      expect(sentCount(debt, 'UserWillGetFined'), name).toBe(warned);
    }
    await expectNoDrift(set.cas.id);
  });

  test('S3: The fine round reads every page of debtors', async ({ page }) => {
    test.setTimeout(300_000);
    const treasurer = await arrangeTreasurer();
    await scenario.arrangeFineRound({ at: daysAgo(7), referenceDate: daysAgo(14) });
    for (let index = 0; index < 60; index += 1) {
      await arrangeDebtor(`Many${index}`, [[daysAgo(10), -1000]]);
    }
    const driver = new BackofficeDebtAndFinesDriver(page);
    const requests = driver.recordRequests();
    await driver.signInMock(treasurer.id, '/backoffice/debt-and-fines/fine-rounds/new');
    await reviewRound(driver);
    await expect(
      driver.card('fine-round-fined').getByRole('checkbox', { name: /^Fine DfMany/ }),
    ).toHaveCount(60);
    await expect(driver.card('fine-round-fined')).toContainText(/^.*60 of \d+ people/s);
    const eligible = requests.filter(({ path }) => path === '/fines/eligible');
    for (const dates of [1, 2]) {
      const skips = eligible
        .filter(({ searchParams }) => searchParams.getAll('referenceDates').length === dates)
        .map(({ searchParams }) => searchParams.get('skip'));
      expect(skips).toEqual(expect.arrayContaining(['0', '50']));
    }
    await driver.button('Continue').click();
    await driver.button('Hand out round').click();
    await expect(driver.heading(/^Fine round of/, { level: 1 })).toBeVisible();
    const { rounds } = await scenario.inspectFineRounds();
    const round = rounds.reduce((newest, entry) => (entry.id > newest.id ? entry : newest));
    expect(round.fines).toHaveLength(60);
    expect(new Set(round.fines.map(({ amountCents }) => amountCents))).toEqual(new Set([200]));
  });

  test('S4: A round in which nobody is fined is still recorded', async ({ page }) => {
    const treasurer = await arrangeTreasurer();
    await scenario.arrangeFineRound({ at: daysAgo(7), referenceDate: daysAgo(14) });
    await arrangeDebtor('Eva', [[daysAgo(2), -800]]);
    const driver = new BackofficeDebtAndFinesDriver(page);
    const requests = driver.recordRequests();
    await driver.signInMock(treasurer.id, '/backoffice/debt-and-fines/fine-rounds/new');
    await reviewRound(driver);
    await driver.button('Continue').click();
    await expect(page.getByText('Fine nobody and warn 1 person')).toBeVisible();
    await driver.button('Hand out round').click();
    await expect(page.getByText('Nobody was fined in this round.')).toBeVisible();

    const handout = requests.find(
      ({ method, path }) => method === 'POST' && path === '/fines/handouts',
    );
    expect(handout?.body).toMatchObject({ userIds: [] });
    const { rounds } = await scenario.inspectFineRounds();
    const round = rounds.reduce((newest, entry) => (entry.id > newest.id ? entry : newest));
    expect(round.fines).toHaveLength(0);
    expect(sentCount(await scenario.inspectDebt(email('Eva')), 'UserWillGetFined')).toBe(1);

    await driver.openTab('Fine rounds');
    await expect(driver.card('fine-rounds').getByRole('row').nth(1)).toContainText('€0,00');
    await driver.link('Start fine round').click();
    await expect(driver.field('Previous measurement date')).toHaveValue(
      await dateFieldText(page, round.createdAt),
    );
  });

  test('S5: A failed handout sends no warnings, and failed warnings can be retried alone', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer();
    await arrangeSecondRoundSet();
    const driver = new BackofficeDebtAndFinesDriver(page);
    const requests = driver.recordRequests();
    const fail = { status: 500, json: { code: 'INTERNAL_SERVER_ERROR', message: 'Stubbed' } };
    await page.route('**/v1/fines/handouts', (route) =>
      route.request().method() === 'POST' ? route.fulfill(fail) : route.fallback(),
    );
    const before = await scenario.inspectFineRounds();
    await driver.signInMock(treasurer.id, '/backoffice/debt-and-fines/fine-rounds/new');
    await reviewRound(driver);
    await driver.button('Continue').click();
    await driver.button('Hand out round').click();
    await expect(page.getByText('Nothing was handed out and nobody was warned')).toBeVisible();
    await expect(page.getByText('Fine 3 people €10,00 in total and warn 2 people')).toBeVisible();
    expect(requests.filter(({ path }) => path === '/fines/notify')).toHaveLength(0);
    expect((await scenario.inspectFineRounds()).rounds).toHaveLength(before.rounds.length);

    await page.unroute('**/v1/fines/handouts');
    await page.route('**/v1/fines/notify', (route) => route.fulfill(fail), { times: 1 });
    await driver.button('Hand out round').click();
    await expect(page.getByText('The warnings were not sent')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s5-warnings-failed.png');
    await driver.button('Send warnings again').click();
    await expect(page.getByText('The warnings were sent.')).toBeVisible();
    await expect(driver.button('Send warnings again')).toHaveCount(0);
    await page.reload();
    await expect(driver.card('fine-round-fines')).toBeVisible();
    await expect(page.getByText('The warnings were not sent')).toHaveCount(0);

    const after = await scenario.inspectFineRounds();
    expect(after.rounds).toHaveLength(before.rounds.length + 1);
    expect(after.rounds.reduce((a, b) => (b.id > a.id ? b : a)).fines).toHaveLength(3);
    for (const name of ['Eva', 'Gijs']) {
      expect(sentCount(await scenario.inspectDebt(email(name)), 'UserWillGetFined')).toBe(1);
    }
  });

  test('S6: A treasurer deletes one fine handed out by mistake and the balance is exactly restored', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer();
    const anna = await arrangeDebtor('Anna', [[daysAgo(20), -900]]);
    await arrangeDebtor('Bram', [[daysAgo(20), -2400]]);
    await arrangeDebtor('Joep', [[daysAgo(20), -1400]]);
    const round = await scenario.arrangeFineRound({
      at: daysAgo(7),
      referenceDate: daysAgo(14),
      userEmails: [email('Anna'), email('Bram'), email('Joep')],
    });
    await scenario.arrangeWaiver({ email: email('Bram'), totalCents: 400, at: daysAgo(6) });
    await scenario.arrangeWriteOff({ email: email('Joep') });
    const annaBefore = await scenario.inspectDebt(email('Anna'));
    expect(annaBefore.balanceCents).toBe(-1000);

    const driver = new BackofficeDebtAndFinesDriver(page);
    await driver.signInMock(
      treasurer.id,
      `/backoffice/debt-and-fines/fine-rounds/${round.roundId}`,
    );
    for (const [name, amount] of [
      ['DfAnna Tester', '€1,00'],
      ['DfBram Tester', '€4,00'],
    ] as const) {
      await driver.button(`Delete fine of ${name}`).click();
      const dialog = driver.dialog('Delete this fine?');
      await expect(dialog).toContainText(name);
      await expect(dialog).toContainText(amount);
      await driver.confirm('Delete this fine?', 'Delete fine');
      await expect(dialog).toHaveCount(0);
      await expect(driver.row('fine-round-fines', name)).toHaveCount(0);
    }
    await driver.button('Delete fine of DfJoep Tester').click();
    await driver.confirm('Delete this fine?', 'Delete fine');
    await expect(
      driver.dialog('Delete this fine?').getByText(/This account is closed/),
    ).toBeVisible();
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s6-closed-account.png');
    await driver.confirm('Delete this fine?', 'Cancel');
    await expect(driver.row('fine-round-fines', 'DfJoep')).toBeVisible();

    const annaAfter = await scenario.inspectDebt(email('Anna'));
    expect(annaAfter.balanceCents).toBe(-900);
    expect(annaAfter.fines).toHaveLength(0);
    expect(annaAfter.notifications).toEqual(annaBefore.notifications);
    const bram = await scenario.inspectDebt(email('Bram'));
    expect(bram).toMatchObject({ balanceCents: -2400, fines: [], waivers: [] });
    const joep = await scenario.inspectDebt(email('Joep'));
    expect(joep.balanceCents).toBe(0);
    expect(joep.fines).toHaveLength(1);
    const audit = await scenario.inspectDebtAudit({
      entityType: 'Fine',
      entityId: round.fines.find(({ userId }) => userId === anna.id)!.id,
    });
    expect(audit.audits.map(({ action }) => action)).toContain('fine.delete');
    await expectNoDrift(anna.id);
  });

  test('S7: A treasurer deletes a whole fine round and the next round starts from the round before', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer();
    await arrangeDebtor('Anna', [[daysAgo(30), -900]]);
    await arrangeDebtor('Bram', [[daysAgo(30), -2400]]);
    const older = await scenario.arrangeFineRound({ at: daysAgo(14), referenceDate: daysAgo(21) });
    const newer = await scenario.arrangeFineRound({
      at: daysAgo(7),
      referenceDate: daysAgo(14, 1),
      userEmails: [email('Anna'), email('Bram')],
    });
    const driver = new BackofficeDebtAndFinesDriver(page);
    await driver.signInMock(
      treasurer.id,
      `/backoffice/debt-and-fines/fine-rounds/${newer.roundId}`,
    );
    await driver.button('Delete fine round').click();
    await expect(driver.dialog('Delete this fine round?')).toContainText('2 fines of €5,00');
    await driver.confirm('Delete this fine round?', 'Delete fine round');
    await expect(driver.link('Start fine round')).toBeVisible();
    await driver.link('Start fine round').click();
    await expect(driver.field('Previous measurement date')).toHaveValue(
      await dateFieldText(page, older.createdAt),
    );

    const { rounds } = await scenario.inspectFineRounds();
    expect(rounds.map(({ id }) => id)).not.toContain(newer.roundId);
    expect((await scenario.inspectDebt(email('Anna'))).balanceCents).toBe(-900);
    expect((await scenario.inspectDebt(email('Bram'))).balanceCents).toBe(-2400);
    const audit = await scenario.inspectDebtAudit({
      entityType: 'FineHandoutEvent',
      entityId: newer.roundId,
    });
    expect(audit.audits.map(({ action }) => action)).toContain('fine.delete_handout');
  });

  test('S8: A treasurer emails a debt reminder to selected debtors', async ({ page }) => {
    const treasurer = await arrangeTreasurer();
    await arrangeDebtor('Anna', [[daysAgo(5), -1240]]);
    await arrangeDebtor('Bram', [[daysAgo(5), -310]]);
    await arrangeDebtor('Eva', [[daysAgo(5), -450]]);
    const driver = new BackofficeDebtAndFinesDriver(page);
    const requests = driver.recordRequests();
    await driver.signInMock(treasurer.id);
    for (const name of ['Anna', 'Bram', 'Eva']) {
      await page.getByRole('checkbox', { name: `Select Df${name} Tester` }).check();
    }
    await scenario.arrangeDebtor({
      email: email('Eva'),
      type: 'MEMBER',
      balanceHistory: [{ at: daysAgo(0, -1), cents: 50 }],
    });
    await driver.button('Email 3 selected debtors').click();
    const title = 'Email 3 people that their balance is negative';
    await expect(driver.dialog(title)).toBeVisible();
    await driver.confirm(title, 'Send email');
    await expect(page.getByText('Sent to everyone who is still in debt')).toBeVisible();

    expect(requests.filter(({ path }) => path === '/fines/notify/debt')).toHaveLength(1);
    for (const [name, sent, balance] of [
      ['Anna', 1, -1240],
      ['Bram', 1, -310],
      ['Eva', 0, 50],
    ] as const) {
      const debt = await scenario.inspectDebt(email(name));
      expect(sentCount(debt, 'UserDebtReminder'), name).toBe(sent);
      expect(debt.balanceCents, name).toBe(balance);
    }
  });

  test("S9: A treasurer writes off an alumnus's unrecoverable debt and the account is closed", async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer(-500);
    await arrangeDebtor('Cas', [[daysAgo(20), -4300]], {
      type: 'LOCAL_USER',
      inactive: true,
      nfc: true,
    });
    await scenario.arrangeFineRound({
      at: daysAgo(7),
      referenceDate: daysAgo(14),
      userEmails: [email('Cas')],
    });
    const dirk = await arrangeDebtor('Dirk', [[daysAgo(5), 500]]);
    await arrangeDebtor('Gert', [[daysAgo(5), -2000]], { inactive: true });

    const driver = new BackofficeDebtAndFinesDriver(page);
    const token = await driver.signInMock(treasurer.id);
    await expect(driver.row('active-debtors', 'DfTreasurer')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Write off debt/ })).toHaveCount(0);
    await driver.openTab('Inactive debtors');

    await driver.button('Write off debt of DfCas Tester').click();
    const dialog = driver.dialog('Write off debt');
    await expect(dialog).toContainText('DfCas Tester');
    await expect(dialog).toContainText('€48,00');
    await expect(dialog).toContainText('closed and deleted');
    const submit = dialog.getByRole('button', { name: 'Write off debt', exact: true });
    await expect(submit).toBeDisabled();
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s9-confirm.png');
    await dialog.getByRole('checkbox', { name: 'I understand this cannot be undone' }).check();
    await submit.click();
    await expect(dialog).toHaveCount(0);
    await expect(driver.row('inactive-debtors', 'DfCas')).toHaveCount(0);
    await expect(driver.link('Open the write-off')).toHaveAttribute(
      'href',
      /\/backoffice\/write-offs\/\d+$/,
    );
    await driver.tab('Past write-offs').click();
    await expect(driver.row('write-offs-list', 'DfCas')).toContainText('€48,00');
    await driver.tab('Inactive debtors').click();

    await page.route('**/v1/write-offs', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 409, json: { code: 'DEPOSIT_PENDING', message: 'Stubbed' } })
        : route.fallback(),
    );
    await driver.button('Write off debt of DfGert Tester').click();
    await dialog.getByRole('checkbox', { name: 'I understand this cannot be undone' }).check();
    await submit.click();
    await expect(dialog.getByText(/top-up for this person is being processed/)).toBeVisible();

    const cas = await scenario.inspectDebt(email('Cas'));
    expect(cas).toMatchObject({ balanceCents: 0, currentFines: null, hasNfc: false });
    expect(cas.user).toMatchObject({ deleted: true, active: false });
    expect(cas.writeOffs).toHaveLength(1);
    expect(cas.writeOffs[0]).toMatchObject({
      amountCents: 4800,
      transfer: {
        fromId: null,
        toId: cas.user.id,
        amountCents: 4800,
        vatGroup: { percentage: 21 },
      },
    });
    const audit = await scenario.inspectDebtAudit({
      entityType: 'WriteOff',
      entityId: cas.writeOffs[0]!.id,
    });
    expect(audit.audits.map(({ action }) => action)).toContain('write_off.create');
    expect(await scenario.inspectDebt(email('Gert'))).toMatchObject({
      balanceCents: -2000,
      writeOffs: [],
    });
    await expectCode(
      await api(token, 'POST', '/write-offs', { toId: dirk.id }),
      409,
      'USER_HAS_BALANCE',
    );
    await expectCode(
      await api(token, 'POST', '/write-offs', { toId: treasurer.id }),
      400,
      'CANNOT_WRITE_OFF_SELF',
    );
  });

  test('S10: A treasurer finds a write-off and downloads its PDF', async ({ page }) => {
    const treasurer = await arrangeTreasurer();
    await arrangeDebtor('Old', [[`${LAST_YEAR}-01-10T12:00:00Z`, -1500]]);
    await scenario.arrangeWriteOff({ email: email('Old'), at: `${LAST_YEAR}-05-10T12:00:00Z` });
    await arrangeDebtor('Cas', [[daysAgo(5), -4800]]);
    const cas = await scenario.arrangeWriteOff({ email: email('Cas') });
    const driver = new BackofficeDebtAndFinesDriver(page);
    const requests = driver.recordRequests();
    await driver.signInMock(treasurer.id, '/backoffice/write-offs?tab=history');
    await expect(driver.row('write-offs-list', 'DfOld')).toBeVisible();
    await driver.field('From').fill(`${THIS_YEAR}-01-01`);
    await expect(driver.row('write-offs-list', 'DfOld')).toHaveCount(0);
    const fromRow = await driver.capture(driver.button('Download PDF for DfCas Tester'));
    expect(fromRow.suggestedFilename()).toBe(`write-off-${cas.writeOffId}.pdf`);
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s10-list.png');
    const number = `SDS-WR-${String(cas.writeOffId).padStart(4, '0')}`;
    await driver.link(number).click();
    await expect(driver.heading(number, { level: 1 })).toBeVisible();
    await expect(page.getByText('DfCas Tester').first()).toBeVisible();
    await expect(page.getByText('€48,00').first()).toBeVisible();
    await expect(page.getByText(`#${cas.transferId}`)).toBeVisible();
    const download = await driver.capture(driver.button('Download PDF'));
    expect(download.suggestedFilename()).toBe(`write-off-${cas.writeOffId}.pdf`);
    expect(requests.every(({ method }) => method === 'GET')).toBe(true);
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s10-write-off.png');
  });

  test('S11: Idle accounts are warned a year ahead, then charged every year until their balance is €0', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer();
    const people: ReadonlyArray<
      readonly [name: string, years: number, cents: number, warned?: number, charged?: number]
    > = [
      ['Hanna', 2, 2500],
      ['Olaf', 3, 3000],
      ['Jet', 3, 400, 13],
      ['Kees', 3, 3000, 13],
      ['Mila', 5, 600, 36, 13],
      ['Ivo', 2, 2500, 3],
      ['Noor', 4, 2000, 24, 3],
      ['Lars', 3, 0, 24],
    ];
    for (const [name, idleYears, balanceCents, warned, charged] of people) {
      await scenario.arrangeIdleUser({
        email: email(name),
        firstName: `Df${name}`,
        lastName: 'Tester',
        idleYears,
        balanceCents,
        warnedAt: warned === undefined ? undefined : monthsAgo(warned),
        chargedAt: charged === undefined ? undefined : monthsAgo(charged),
      });
    }
    const keesBefore = await scenario.inspectDebt(email('Kees'));

    const driver = new BackofficeDebtAndFinesDriver(page);
    await driver.signInMock(treasurer.id, '/backoffice/administrative-costs');
    const requests = driver.recordRequests();
    await expect(driver.row('administrative-costs-handed-out', 'DfMila')).toBeVisible();
    await driver.expectFitsWindow('administrative-costs-handed-out');
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s11-tab.png');
    await driver.link('Start administrative costs').click();
    const notification = driver.card('administrative-costs-notification');
    const handout = driver.card('administrative-costs-handout');
    await expect(notification.getByRole('checkbox', { name: /^Select Df/ })).toHaveCount(2);
    await expect(notification).toContainText('DfHanna');
    await expect(notification).toContainText('DfOlaf');
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s11-notification.png');
    await driver.button('Continue').click();
    await expect(handout.getByRole('checkbox', { name: /^Select Df/ })).toHaveCount(3);
    for (const [name, balance, costs] of [
      ['DfJet', '€4,00', '€4,00'],
      ['DfKees', '€30,00', '€10,00'],
      ['DfMila', '€6,00', '€6,00'],
    ] as const) {
      const cells = driver.row('administrative-costs-handout', name).getByRole('cell');
      await expect(cells.nth(3)).toHaveText(balance);
      await expect(cells.nth(4)).toHaveText(costs);
    }
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s11-handout.png');
    await driver.button('Continue').click();

    const confirm = driver.card('administrative-costs-confirm');
    await expect(confirm).toContainText('Notify 2 people and take €20,00 in total from 3 people');
    await expect(confirm).toContainText('The costs are €10,00 per person.');
    await expect(confirm).toContainText('nobody goes below €0');
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s11-confirm.png');
    expect(requests.filter(({ method }) => method !== 'GET')).toHaveLength(0);
    await driver.button('Notify and hand out').click();
    await expect(page.getByText('The notifications were sent.')).toBeVisible();
    await expect(page.getByText('Costs handed out to 3 people, €20,00 in total.')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s11-done.png');
    expect(requests.filter(({ method }) => method === 'POST').map(({ path }) => path)).toEqual([
      '/inactive-administrative-costs/handout',
      '/inactive-administrative-costs/notify',
    ]);
    await driver.link('Back to administrative costs').click();
    for (const [name, amount] of [
      ['DfJet', '€4,00'],
      ['DfKees', '€10,00'],
      ['DfMila', '€6,00'],
    ] as const) {
      await expect(driver.row('administrative-costs-handed-out', name).first()).toContainText(
        amount,
      );
    }
    await driver.link('Start administrative costs').click();
    for (const step of [notification, handout]) {
      await expect(step).toHaveAttribute('aria-busy', 'false');
      await expect(step.getByRole('checkbox', { name: /^Select Df/ })).toHaveCount(0);
      await driver.button('Continue').click();
    }

    for (const name of ['Hanna', 'Olaf']) {
      const debt = await scenario.inspectDebt(email(name));
      expect(Date.now() - Date.parse(debt.inactiveNotificationSentAt!)).toBeLessThan(120_000);
      expect(sentCount(debt, 'InactiveAdministrativeCostNotification')).toBe(1);
      expect(debt.inactivityFees).toHaveLength(0);
    }
    const kees = await scenario.inspectDebt(email('Kees'));
    expect(kees.balanceCents).toBe(2000);
    expect(kees.inactiveNotificationSentAt).toBe(keesBefore.inactiveNotificationSentAt);
    for (const [name, balance, feeCount, chargedCents] of [
      ['Jet', 0, 1, 400],
      ['Kees', 2000, 1, 1000],
      ['Mila', 0, 2, 600],
    ] as const) {
      const debt = await scenario.inspectDebt(email(name));
      expect(debt.balanceCents, name).toBe(balance);
      expect(debt.inactivityFees, name).toHaveLength(feeCount);
      const newestFee = [...debt.inactivityFees].sort((a, b) => b.id - a.id)[0]!;
      expect(newestFee.amountCents, name).toBe(chargedCents);
      expect(sentCount(debt, 'UserGotInactiveAdministrativeCost'), name).toBe(1);
      const audit = await scenario.inspectDebtAudit({
        entityType: 'InactiveAdministrativeCost',
        entityId: newestFee.id,
      });
      expect(audit.audits.map(({ action }) => action), name).toContain(
        'inactive_administrative_cost.create',
      );
      await expectNoDrift(debt.user.id);
    }
    const ivo = await scenario.inspectDebt(email('Ivo'));
    expect(ivo).toMatchObject({ balanceCents: 2500, inactivityFees: [] });
    expect(costNotifications(ivo)).toEqual([]);
    const noor = await scenario.inspectDebt(email('Noor'));
    expect(noor.balanceCents).toBe(2000);
    expect(noor.inactivityFees).toHaveLength(1);
    expect(costNotifications(noor)).toEqual([]);
    const lars = await scenario.inspectDebt(email('Lars'));
    expect(lars).toMatchObject({ balanceCents: 0, inactivityFees: [] });
    expect(costNotifications(lars)).toEqual([]);

    const token = await driver.signInMock(treasurer.id);
    const again = await api(token, 'POST', '/inactive-administrative-costs/handout', {
      userIds: [kees.user.id],
    });
    expect(again.status).toBe(201);
    expect(await again.json()).toEqual([]);
  });

  test('S12: A treasurer deletes an administrative cost charged by mistake', async ({ page }) => {
    const treasurer = await arrangeTreasurer();
    const kees = await scenario.arrangeIdleUser({
      email: email('Kees'),
      firstName: 'DfKees',
      lastName: 'Tester',
      idleYears: 4,
      balanceCents: 2000,
      warnedAt: monthsAgo(24),
      chargedAt: daysAgo(2),
    });
    const before = await scenario.inspectDebt(email('Kees'));
    const driver = new BackofficeDebtAndFinesDriver(page);
    await driver.signInMock(treasurer.id, '/backoffice/administrative-costs');
    await driver.button('Delete costs of €10,00 for DfKees Tester').click();
    const dialog = driver.dialog('Delete these costs?');
    await expect(dialog).toContainText('DfKees Tester');
    await expect(dialog).toContainText('€10,00');
    await driver.confirm('Delete these costs?', 'Delete costs');
    await expect(dialog).toHaveCount(0);
    await expect(driver.row('administrative-costs-handed-out', 'DfKees')).toHaveCount(0);

    const after = await scenario.inspectDebt(email('Kees'));
    expect(after).toMatchObject({ balanceCents: 3000, inactivityFees: [] });
    expect(after.notifications).toEqual(before.notifications);
    const audit = await scenario.inspectDebtAudit({
      entityType: 'InactiveAdministrativeCost',
      entityId: kees.fee!.id,
    });
    expect(audit.audits.map(({ action }) => action)).toContain(
      'inactive_administrative_cost.delete',
    );
    await expectNoDrift(kees.user.id);
  });

  test('S13: A treasurer previews, stores and downloads the fine and administrative cost reports for a period', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer();
    const start = `${LAST_YEAR}-01-05T12:00:00+01:00`;
    await arrangeDebtor('Anna', [[start, -700]]);
    await arrangeDebtor('Bram', [[start, -2400]]);
    await arrangeDebtor('Cas', [[start, -6000]]);
    await arrangeDebtor('Dirk', [[start, -6000]]);
    await scenario.arrangeFineRound({
      at: `${LAST_YEAR}-03-10T12:00:00+01:00`,
      referenceDate: `${LAST_YEAR}-03-03T12:00:00+01:00`,
      userEmails: [email('Anna'), email('Bram')],
    });
    await scenario.arrangeFineRound({
      at: `${LAST_YEAR}-03-31T23:30:00+02:00`,
      referenceDate: `${LAST_YEAR}-03-20T12:00:00+01:00`,
      userEmails: [email('Cas')],
    });
    await scenario.arrangeFineRound({
      at: `${LAST_YEAR}-04-01T00:30:00+02:00`,
      referenceDate: `${LAST_YEAR}-03-31T23:45:00+02:00`,
      userEmails: [email('Dirk')],
    });
    for (const [totalCents, day] of [
      [50, 12],
      [200, 14],
    ] as const) {
      await scenario.arrangeWaiver({
        email: email('Bram'),
        totalCents,
        at: `${LAST_YEAR}-03-${day}T12:00:00+01:00`,
      });
    }
    for (const [name, balanceCents, feeCents] of [
      ['Jet', 0, 400],
      ['Kees', 2000, 1000],
    ] as const) {
      await scenario.arrangeIdleUser({
        email: email(name),
        firstName: `Df${name}`,
        lastName: 'Tester',
        idleYears: 6,
        balanceCents,
        feeCents,
        warnedAt: `${LAST_YEAR - 2}-01-10T12:00:00+01:00`,
        chargedAt: `${LAST_YEAR}-03-15T12:00:00+01:00`,
      });
    }

    const driver = new BackofficeDebtAndFinesDriver(page);
    const requests = driver.recordRequests();
    await driver.signInMock(treasurer.id, '/backoffice/debt-and-fines?tab=reports');
    const march = [`${LAST_YEAR}-03-01`, `${LAST_YEAR}-03-31`] as const;
    const from = new Date(`${LAST_YEAR}-03-01T00:00:00+01:00`).toISOString();
    const to = new Date(`${LAST_YEAR}-04-01T00:00:00+02:00`).toISOString();

    const dialog = await previewPeriod(driver, ...march);
    const figures = dialog.getByTestId('report-figures');
    for (const text of ['3', '€10,00', 'Waived for 1 person', '€2,00', '€8,00', '€6,61', '€1,39']) {
      await expect(figures).toContainText(text);
    }
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s13-preview.png');
    expect(requests.every(({ method }) => method === 'GET')).toBe(true);
    await storePeriod(driver, ...march, 'March fines');
    const fineReportId = await expectReportPage(page, 'SDS-FR');
    await expect(page.getByText('March fines').first()).toBeVisible();
    const finePdf = await driver.capture(driver.button('Download PDF'));
    expect(finePdf.suggestedFilename()).toBe(`SDS-FR-${String(fineReportId).padStart(4, '0')}.pdf`);
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s13-report.png');

    await driver.openTab('Cost reports');
    const feeDialog = await previewPeriod(driver, ...march);
    for (const text of ['2', '€14,00', '€11,57', '€2,43']) {
      await expect(feeDialog.getByTestId('report-figures')).toContainText(text);
    }
    await storePeriod(driver, ...march, 'March fees');
    const feeReportId = await expectReportPage(page, 'SDS-IC');
    await driver.capture(driver.button('Download PDF'));

    await driver.openTab('Fine reports');
    await expect(driver.row('debt-reports', 'March fines')).toBeVisible();
    await expect(driver.row('debt-reports', 'March fees')).toHaveCount(0);
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s13-fines.png');
    const overlap = await storePeriod(
      driver,
      `${LAST_YEAR}-03-15`,
      `${LAST_YEAR}-04-15`,
      'April fines',
    );
    await expect(overlap.getByText(/overlaps a stored report/)).toBeVisible();
    await expect(overlap.getByLabel('From', { exact: true })).toHaveValue(
      `15/03/${LAST_YEAR} 00:00`,
    );
    await expect(overlap.getByRole('textbox', { name: 'Reference' })).toHaveValue('April fines');
    await storePeriod(driver, `${LAST_YEAR}-04-01`, `${LAST_YEAR}-04-30`, 'April fines');
    const aprilId = await expectReportPage(page, 'SDS-FR');
    expect(aprilId).not.toBe(fineReportId);

    await driver.openTab('Fine reports');
    const today = await localInput(page, new Date().toISOString());
    const refused = await previewPeriod(driver, `${LAST_YEAR}-05-01`, today.slice(0, 10));
    await expect(refused.getByText('The period cannot end in the future.')).toBeVisible();

    await driver.openTab('Fine reports');
    await driver.button('Make report').click();
    const rest = driver.dialog('Make report');
    await expect(rest.getByLabel('From', { exact: true })).toHaveValue(`01/05/${LAST_YEAR} 00:00`);
    const defaultUntil = await rest.getByLabel('Until', { exact: true }).inputValue();
    expect(defaultUntil.slice(0, 10)).toBe(today.slice(0, 10).split('-').reverse().join('/'));
    await rest.getByRole('button', { name: 'Show figures', exact: true }).click();
    await expect(rest.getByTestId('report-figures')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s13-defaults.png');
    await rest.getByRole('textbox', { name: 'Reference' }).fill('Rest of the fines');
    await rest.getByRole('button', { name: 'Store report', exact: true }).click();
    const restId = await expectReportPage(page, 'SDS-FR');
    const restReport = await scenario.inspectDebtReport({ id: restId, kind: 'fines' });
    expect(Date.parse(restReport.report!.fromDate)).toBe(
      Date.parse(`${LAST_YEAR}-05-01T00:00:00+02:00`),
    );
    expect(Date.now() - Date.parse(restReport.report!.toDate)).toBeLessThan(120_000);

    await driver.openTab('Fine reports');
    await driver.button('Make report').click();
    await driver
      .dialog('Make report')
      .getByRole('button', { name: 'Show figures', exact: true })
      .click();
    await expect(driver.dialog('Make report').getByTestId('report-figures')).toBeVisible();
    const following = requests.filter(({ path }) => path === '/fines/report').at(-1)!;
    expect(Date.parse(following.searchParams.get('fromDate')!)).toBe(
      Date.parse(restReport.report!.toDate),
    );

    for (const path of ['/fines/report', '/inactive-administrative-costs/report']) {
      const preview = requests.find((request) => request.path === path)!;
      expect(preview.searchParams.get('fromDate')).toBe(from);
      expect(preview.searchParams.get('tillDate')).toBe(to);
      const stored = requests.find(
        (request) => request.path === `${path}s` && request.method === 'POST',
      )!;
      expect(stored.body).toMatchObject({ fromDate: from, toDate: to });
    }
    const fines = await scenario.inspectDebtReport({ id: fineReportId, kind: 'fines' });
    expect(fines.report).toMatchObject({
      count: 3,
      handedOutCents: 1000,
      waivedCount: 1,
      waivedCents: 200,
      totalInclVatCents: 800,
      totalExclVatCents: 661,
      vatCents: 139,
    });
    expect(fines.pdfVersions).toHaveLength(1);
    expect(fines.audits.map(({ action }) => action)).toEqual(['fine_report.create']);
    const fees = await scenario.inspectDebtReport({ id: feeReportId, kind: 'inactivity-fees' });
    expect(fees.report).toMatchObject({
      count: 2,
      totalInclVatCents: 1400,
      totalExclVatCents: 1157,
      vatCents: 243,
    });
    expect(fees.pdfVersions).toHaveLength(1);
    expect(fees.audits.map(({ action }) => action)).toEqual([
      'inactive_administrative_cost_report.create',
    ]);
    const april = await scenario.inspectDebtReport({ id: aprilId, kind: 'fines' });
    expect(april.report).toMatchObject({ count: 1, handedOutCents: 500 });
  });

  test('S14: Partial and missing permissions hide what the user cannot do', async ({ page }) => {
    await arrangeDebtor('Anna', [[daysAgo(20), -1240]]);
    const round = await scenario.arrangeFineRound({
      at: daysAgo(7),
      referenceDate: daysAgo(14),
      userEmails: [email('Anna')],
    });
    await arrangeDebtor('Cas', [[daysAgo(5), -4800]]);
    const writeOff = await scenario.arrangeWriteOff({ email: email('Cas') });
    const storedReport = await scenario.arrangeDebtReport({
      kind: 'fines',
      from: `${LAST_YEAR}-02-01`,
      to: `${LAST_YEAR}-02-28`,
      reference: 'February',
    });
    async function viewer(name: string, permissions: readonly string[]) {
      const { user } = await scenario.arrangeUser({
        email: email(name),
        firstName: `Df${name}`,
        lastName: 'Viewer',
        type: 'MEMBER',
        balanceCents: 0,
      });
      if (permissions.length > 0) {
        await scenario.arrangeCustomRole({
          email: user.email,
          roleName: `Df ${name}`,
          permissions,
        });
      }
      return user;
    }
    const writeOffViewer = await viewer('WriteOffs', ['get:all:WriteOff:*']);
    const fineViewer = await viewer('Fines', [
      'get:all:Fine:*',
      'notify:all:Fine:*',
      'get:all:Balance:*',
    ]);
    const nobody = await viewer('Nobody', []);
    const driver = new BackofficeDebtAndFinesDriver(page);

    async function expectScreens(names: readonly string[]) {
      for (const name of ['Debt & fines', 'Write-offs', 'Administrative costs']) {
        await expect(driver.sidebarNav().getByRole('link', { name })).toHaveCount(
          names.includes(name) ? 1 : 0,
        );
      }
    }
    await driver.signInMock(writeOffViewer.id, '/backoffice/');
    await driver.sidebarNav().getByRole('link', { name: 'Write-offs' }).click();
    await expect(driver.row('write-offs-list', 'DfCas')).toBeVisible();
    await expectScreens(['Write-offs']);
    await expect(driver.tabs()).toHaveText(['Past write-offs']);
    await expect(driver.card('inactive-debtors')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Write off debt/ })).toHaveCount(0);
    await driver.open('/backoffice/debt-and-fines');
    await expect(page.getByText('No access to Debt & fines')).toBeVisible();

    const fineToken = await driver.signInMock(fineViewer.id);
    await expect(driver.tabs()).toHaveText(['Active debtors', 'Fine rounds', 'Reports']);
    await expectScreens(['Debt & fines']);
    await page.getByRole('checkbox', { name: 'Select DfAnna Tester' }).check();
    await expect(driver.button('Email 1 selected debtor')).toBeEnabled();
    await expect(page.getByRole('button', { name: /^Write off debt/ })).toHaveCount(0);
    await driver.tab('Fine rounds').click();
    await expect(driver.row('fine-rounds', '€2,00')).toContainText('Admin SudoSOS');
    await expect(driver.link('Start fine round')).toHaveCount(0);
    await driver.open(`/backoffice/debt-and-fines/fine-rounds/${round.roundId}`);
    await expect(driver.row('fine-round-fines', 'DfAnna')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Delete/ })).toHaveCount(0);
    await driver.openTab('Fine reports');
    await expect(driver.row('debt-reports', 'February')).toBeVisible();
    await expect(driver.button('Make report')).toHaveCount(0);
    const dialog = await previewPeriod(
      driver,
      `${LAST_YEAR}-03-01`,
      `${LAST_YEAR}-03-31`,
      'Preview a period',
    );
    await expect(dialog.getByTestId('report-figures')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Store report' })).toHaveCount(0);
    await driver.open(`/backoffice/debt-and-fines/reports/${storedReport.report.id}`);
    await expect(driver.button('Download PDF')).toBeVisible();
    await expect(driver.button('Edit reference')).toHaveCount(0);
    await expect(driver.button('Cancel report')).toHaveCount(0);

    const period = {
      fromDate: `${LAST_YEAR}-06-01T00:00:00+02:00`,
      toDate: `${LAST_YEAR}-07-01T00:00:00+02:00`,
      reference: 'June',
    };
    const handout = { userIds: [], referenceDate: new Date().toISOString() };
    const reportPath = `/fines/reports/${storedReport.report.id}`;
    for (const [method, path, body] of [
      ['POST', '/fines/handouts', handout],
      ['POST', '/fines/reports', period],
      ['PATCH', reportPath, { reference: 'x' }],
      ['DELETE', reportPath, undefined],
    ] as const) {
      expect((await api(fineToken, method, path, body)).status, `${method} ${path}`).toBe(403);
    }

    const nobodyToken = await driver.signInMock(nobody.id, '/backoffice/debt-and-fines');
    await expect(driver.heading('No backoffice access')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Debt & fines' })).toHaveCount(0);
    const costs = '/inactive-administrative-costs';
    const query = `fromDate=${LAST_YEAR}-06-01&tillDate=${LAST_YEAR}-07-01`;
    const ids = { userIds: [nobody.id] };
    for (const [method, path, body] of [
      ['GET', '/balances/all'],
      ['GET', `/fines/eligible?referenceDates=${encodeURIComponent(daysAgo(1))}`],
      ['GET', '/fines/handouts'],
      ['GET', `/fines/handouts/${round.roundId}`],
      ['POST', '/fines/handouts', handout],
      ['DELETE', `/fines/handouts/${round.roundId}`],
      ['DELETE', `/fines/${round.fines[0]!.id}`],
      ['POST', '/fines/notify', handout],
      ['POST', '/fines/notify/debt', ids],
      ['GET', `/fines/report?${query}`],
      ['GET', '/fines/reports'],
      ['POST', '/fines/reports', period],
      ['GET', reportPath],
      ['PATCH', reportPath, { reference: 'x' }],
      ['DELETE', reportPath],
      ['GET', `${reportPath}/pdf`],
      ['GET', `${reportPath}/pdfs`],
      ['GET', `${reportPath}/pdfs/${storedReport.pdfVersions[0]!.id}/download`],
      ['GET', '/write-offs'],
      ['POST', '/write-offs', { toId: round.fines[0]!.userId }],
      ['GET', `/write-offs/${writeOff.writeOffId}`],
      ['GET', `/write-offs/${writeOff.writeOffId}/pdf/download`],
      ['GET', costs],
      ['POST', costs, { forId: round.fines[0]!.userId }],
      ['GET', `${costs}/1`],
      ['DELETE', `${costs}/1`],
      ['GET', `${costs}/eligible-users`],
      ['POST', `${costs}/notify`, ids],
      ['POST', `${costs}/handout`, ids],
      ['GET', `${costs}/report?${query}`],
      ['GET', `${costs}/reports`],
      ['POST', `${costs}/reports`, period],
      ['GET', `${costs}/reports/1`],
      ['PATCH', `${costs}/reports/1`, { reference: 'x' }],
      ['DELETE', `${costs}/reports/1`],
      ['GET', `${costs}/reports/1/pdf`],
      ['GET', `${costs}/reports/1/pdfs`],
      ['GET', `${costs}/reports/1/pdfs/1/download`],
    ] as ReadonlyArray<[string, string, unknown?]>) {
      expect((await api(nobodyToken, method, path, body)).status, `${method} ${path}`).toBe(403);
    }
    expect((await scenario.inspectDebt(email('Anna'))).fines).toHaveLength(1);
  });

  test('S15: Maintenance blocks ordinary sessions while an override administrator keeps working', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer();
    await arrangeDebtor('Anna', [[daysAgo(5), -1240]]);
    const admin = await scenario.arrangeUser({
      email: email('override'),
      firstName: 'DfOverride',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
      password: 'override-admin-pass',
    });
    const driver = new BackofficeDebtAndFinesDriver(page);
    const token = await driver.signInMock(treasurer.id);
    await expect(driver.row('active-debtors', 'DfAnna')).toBeVisible();
    await scenario.setMaintenance(true);
    try {
      expect((await api(token, 'GET', '/balances/all')).status).toBe(503);
      await page.reload();
      await expect(page.getByText(/maintenance/i).first()).toBeVisible();
      await expect(driver.card('active-debtors')).toHaveCount(0);
      expect(await page.evaluate(() => localStorage.getItem('jwt_token'))).not.toBeNull();

      const auth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
      await driver.open('/backoffice/login');
      await driver.storeToken(auth.token);
      await driver.openTab('Active debtors');
      await expect(page.getByText(/maintenance/i).first()).toBeVisible();
      await page.getByRole('checkbox', { name: 'Select DfAnna Tester' }).check();
      await driver.button('Email 1 selected debtor').click();
      await driver.confirm('Email 1 person that their balance is negative', 'Send email');
      await expect(page.getByText('Sent to everyone who is still in debt')).toBeVisible();
    } finally {
      await scenario.setMaintenance(false);
    }
    expect(sentCount(await scenario.inspectDebt(email('Anna')), 'UserDebtReminder')).toBe(1);
  });

  test('S16: A second round for the same period is refused, and someone who paid after the review is not fined', async ({
    page,
    context,
  }) => {
    const treasurer = await arrangeTreasurer();
    await scenario.arrangeFineRound({ at: daysAgo(7), referenceDate: daysAgo(14) });
    await arrangeDebtor('Anna', [[daysAgo(10), -700]]);
    await arrangeDebtor('Bram', [[daysAgo(10), -2499]]);
    const first = new BackofficeDebtAndFinesDriver(page);
    await first.signInMock(treasurer.id, '/backoffice/debt-and-fines/fine-rounds/new');
    const secondPage = await context.newPage();
    await secondPage.setViewportSize({ width: 1440, height: 900 });
    const second = new BackofficeDebtAndFinesDriver(secondPage);
    const secondRequests = second.recordRequests();
    await second.open('/backoffice/debt-and-fines/fine-rounds/new');
    for (const driver of [first, second]) {
      await reviewRound(driver);
      await expect(driver.row('fine-round-fined', 'DfAnna')).toContainText('€1,00');
      await expect(driver.row('fine-round-fined', 'DfBram')).toContainText('€4,00');
      await driver.button('Continue').click();
    }
    await scenario.arrangeDebtor({
      email: email('Bram'),
      type: 'MEMBER',
      balanceHistory: [{ at: daysAgo(0, -1), cents: 100 }],
    });

    await first.button('Hand out round').click();
    await expect(page.getByText('1 person paid after your review and was not fined')).toBeVisible();
    await expect(first.row('fine-round-fines', 'DfAnna')).toBeVisible();
    await expect(first.row('fine-round-fines', 'DfBram')).toHaveCount(0);
    await first.saveProofScreenshot('backoffice-debt-and-fines-s16-skipped.png');

    await second.button('Hand out round').click();
    await expect(secondPage.getByText(/^A fine round was already handed out at/)).toBeVisible();
    const { rounds } = await scenario.inspectFineRounds();
    const round = rounds.reduce((newest, entry) => (entry.id > newest.id ? entry : newest));
    await expect(second.field('Previous measurement date')).toHaveValue(
      await dateFieldText(secondPage, round.createdAt),
    );
    expect(secondRequests.filter(({ path }) => path === '/fines/notify')).toHaveLength(0);

    expect(round.fines).toHaveLength(1);
    expect(rounds.filter(({ createdAt }) => createdAt === round.createdAt)).toHaveLength(1);
    const anna = await scenario.inspectDebt(email('Anna'));
    expect(anna.balanceCents).toBe(-800);
    const audit = await scenario.inspectDebtAudit({
      entityType: 'FineHandoutEvent',
      entityId: round.id,
    });
    expect(audit.audits[0]!.changes).toMatchObject({ userIds: [anna.user.id] });
    const bram = await scenario.inspectDebt(email('Bram'));
    expect(bram.balanceCents).toBe(100);
    expect(sentCount(bram, 'UserGotFined')).toBe(0);
  });

  test('S17: A treasurer corrects the reference of a report, cancels it, and stores the period again', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer();
    await arrangeDebtor('Bram', [[`${LAST_YEAR}-01-05T12:00:00Z`, -2400]]);
    await scenario.arrangeFineRound({
      at: `${LAST_YEAR}-05-20T12:00:00Z`,
      referenceDate: `${LAST_YEAR}-05-10T12:00:00Z`,
      userEmails: [email('Bram')],
    });
    const may = [`${LAST_YEAR}-05-01`, `${LAST_YEAR}-05-31`] as const;
    const { report } = await scenario.arrangeDebtReport({
      kind: 'fines',
      from: may[0],
      to: may[1],
      reference: 'Mya fines',
    });
    const balance = (await scenario.inspectDebt(email('Bram'))).balanceCents;
    const driver = new BackofficeDebtAndFinesDriver(page);
    const token = await driver.signInMock(
      treasurer.id,
      `/backoffice/debt-and-fines/reports/${report.id}`,
    );
    await driver.button('Edit reference').click();
    await driver
      .dialog('Edit reference')
      .getByRole('textbox', { name: 'Reference' })
      .fill('May fines');
    await driver.confirm('Edit reference', 'Save reference');
    await expect(page.getByText('May fines').first()).toBeVisible();
    await expect(page.getByText('Mya fines')).toHaveCount(0);
    await expect(page.getByTestId('report-figures')).toContainText('€4,00');

    await driver.button('Cancel report').click();
    await driver.confirm(/^Cancel SDS-FR-/, 'Cancel report');
    await expect(page.getByText(/^Cancelled on/).first()).toBeVisible();
    await expect(driver.button('Edit reference')).toHaveCount(0);
    await expect(driver.button('Cancel report')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Download version/ })).toHaveCount(3);
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s17-cancelled.png');
    const number = `SDS-FR-${String(report.id).padStart(4, '0')}`;
    const firstVersion = await driver.capture(driver.button('Download version 1'));
    expect(firstVersion.suggestedFilename()).toBe(`${number}-v1.pdf`);

    await driver.openTab('Fine reports');
    await expect(driver.row('debt-reports', number)).toContainText('Cancelled');
    await storePeriod(driver, ...may, 'May fines again');
    await expect(driver.dialog('Make report')).toHaveCount(0);
    expect(await expectReportPage(page, 'SDS-FR')).not.toBe(report.id);

    const inspected = await scenario.inspectDebtReport({ id: report.id, kind: 'fines' });
    expect(inspected.report!.cancelledAt).not.toBeNull();
    expect(inspected.pdfVersions).toHaveLength(3);
    expect(inspected.audits.map(({ action }) => action).sort()).toEqual([
      'fine_report.create',
      'fine_report.delete',
      'fine_report.update',
    ]);
    await expectCode(
      await api(token, 'PATCH', `/fines/reports/${report.id}`, { reference: 'x' }),
      409,
      'FINE_REPORT_CANCELLED',
    );
    expect((await scenario.inspectDebt(email('Bram'))).balanceCents).toBe(balance);
  });

  test('S18: A fine or administrative cost in a stored report can only be deleted after the report is cancelled', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer();
    const start = `${LAST_YEAR}-01-05T12:00:00Z`;
    await arrangeDebtor('Dirk', [[start, -2400]]);
    await arrangeDebtor('Anna', [[start, -700]]);
    await arrangeDebtor('Bram', [[start, -2400]]);
    const may = await scenario.arrangeFineRound({
      at: `${LAST_YEAR}-05-20T12:00:00Z`,
      referenceDate: `${LAST_YEAR}-05-10T12:00:00Z`,
      userEmails: [email('Dirk')],
    });
    await scenario.arrangeWaiver({
      email: email('Dirk'),
      totalCents: 400,
      at: `${LAST_YEAR}-06-02T12:00:00Z`,
    });
    const june = await scenario.arrangeFineRound({
      at: `${LAST_YEAR}-06-10T12:00:00Z`,
      referenceDate: `${LAST_YEAR}-06-01T12:00:00Z`,
      userEmails: [email('Anna'), email('Bram')],
    });
    const kees = await scenario.arrangeIdleUser({
      email: email('Kees'),
      firstName: 'DfKees',
      lastName: 'Tester',
      idleYears: 6,
      balanceCents: 2000,
      feeCents: 1000,
      warnedAt: `${LAST_YEAR - 2}-01-10T12:00:00Z`,
      chargedAt: `${LAST_YEAR}-06-15T12:00:00Z`,
    });
    const period = { from: `${LAST_YEAR}-06-01`, to: `${LAST_YEAR}-06-30` };
    const fineReport = await scenario.arrangeDebtReport({
      kind: 'fines',
      ...period,
      reference: 'June fines',
    });
    const feeReport = await scenario.arrangeDebtReport({
      kind: 'inactivity-fees',
      ...period,
      reference: 'June fees',
    });
    const before = {
      anna: await scenario.inspectDebt(email('Anna')),
      dirk: await scenario.inspectDebt(email('Dirk')),
    };

    const driver = new BackofficeDebtAndFinesDriver(page);
    const rounds = '/backoffice/debt-and-fines/fine-rounds';
    const token = await driver.signInMock(treasurer.id, `${rounds}/${may.roundId}`);
    await expect(driver.row('fine-round-fines', 'DfDirk')).not.toContainText('In a report');
    await driver.button('Delete fine of DfDirk Tester').click();
    await driver.confirm('Delete this fine?', 'Delete fine');
    await expect(
      driver
        .dialog('Delete this fine?')
        .getByText(/A waiver for this person is in a stored report/),
    ).toBeVisible();
    await driver.confirm('Delete this fine?', 'Cancel');
    await expect(driver.row('fine-round-fines', 'DfDirk')).toBeVisible();

    await driver.open(`${rounds}/${june.roundId}`);
    await expect(driver.row('fine-round-fines', 'DfAnna')).toContainText('In a report');
    await expect(driver.button('Delete fine of DfAnna Tester')).toBeDisabled();
    await expect(driver.button('Delete fine round')).toBeDisabled();
    await expect(page.getByText(/This is in a stored report/).first()).toBeVisible();
    await expect(driver.link('Go to reports').first()).toHaveAttribute('href', /tab=reports/);
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s18-reported.png');
    await driver.openTab('Handed out costs');
    await expect(driver.row('administrative-costs-handed-out', 'DfKees')).toContainText(
      'In a report',
    );
    await expect(driver.button('Delete costs of €10,00 for DfKees Tester')).toBeDisabled();

    const annaFine = before.anna.fines[0]!.id;
    await expectCode(await api(token, 'DELETE', `/fines/${annaFine}`), 409, 'REPORTED_FINE');
    await expectCode(
      await api(token, 'DELETE', `/fines/handouts/${june.roundId}`),
      409,
      'REPORTED_FINE_HANDOUT',
    );
    await expectCode(
      await api(token, 'DELETE', `/inactive-administrative-costs/${kees.fee!.id}`),
      409,
      'REPORTED_COST',
    );
    expect((await scenario.inspectDebt(email('Anna'))).balanceCents).toBe(before.anna.balanceCents);

    async function cancelReport(screen: string, id: number) {
      await driver.open(`/backoffice/${screen}/reports/${id}`);
      await driver.button('Cancel report').click();
      await driver.confirm(/^Cancel SDS-/, 'Cancel report');
      await expect(page.getByText(/^Cancelled on/).first()).toBeVisible();
    }
    await cancelReport('debt-and-fines', fineReport.report.id);
    for (const [roundId, name] of [
      [june.roundId, 'DfAnna'],
      [may.roundId, 'DfDirk'],
    ] as const) {
      await driver.open(`${rounds}/${roundId}`);
      await expect(driver.row('fine-round-fines', name)).not.toContainText('In a report');
      await driver.button(`Delete fine of ${name} Tester`).click();
      await driver.confirm('Delete this fine?', 'Delete fine');
      await expect(driver.dialog('Delete this fine?')).toHaveCount(0);
      await expect(driver.row('fine-round-fines', name)).toHaveCount(0);
    }
    await cancelReport('administrative-costs', feeReport.report.id);
    await driver.openTab('Handed out costs');
    await driver.button('Delete costs of €10,00 for DfKees Tester').click();
    await driver.confirm('Delete these costs?', 'Delete costs');
    await expect(driver.dialog('Delete these costs?')).toHaveCount(0);
    await expect(driver.row('administrative-costs-handed-out', 'DfKees')).toHaveCount(0);

    expect((await scenario.inspectDebt(email('Anna'))).balanceCents).toBe(
      before.anna.balanceCents + 100,
    );
    expect(await scenario.inspectDebt(email('Dirk'))).toMatchObject({
      balanceCents: before.dirk.balanceCents,
      fines: [],
      waivers: [],
    });
    expect((await scenario.inspectDebt(email('Kees'))).balanceCents).toBe(3000);
    const fines = await scenario.inspectDebtReport({ id: fineReport.report.id, kind: 'fines' });
    expect(fines.report).toMatchObject({
      count: 2,
      handedOutCents: 500,
      waivedCents: 400,
      waivedCount: 1,
      totalInclVatCents: 100,
    });
    const fees = await scenario.inspectDebtReport({
      id: feeReport.report.id,
      kind: 'inactivity-fees',
    });
    expect(fees.report).toMatchObject({ count: 1, totalInclVatCents: 1000 });
  });

  test('S19: A fine round can be measured on an earlier moment', async ({ page }) => {
    const treasurer = await arrangeTreasurer();
    await scenario.arrangeFineRound({ at: daysAgo(7), referenceDate: daysAgo(14) });
    const anna = await arrangeDebtor('Anna', [
      [daysAgo(10), -700],
      [daysAgo(3), -900],
      [daysAgo(1), -1500],
    ]);
    const eva = await arrangeDebtor('Eva', [[daysAgo(3), -1200]]);
    await arrangeDebtor('Finn', [
      [daysAgo(10), -1500],
      [daysAgo(1), 200],
    ]);
    await arrangeDebtor('Late', [[daysAgo(1), -2000]]);

    const driver = new BackofficeDebtAndFinesDriver(page);
    const requests = driver.recordRequests();
    await driver.signInMock(treasurer.id, '/backoffice/debt-and-fines/fine-rounds/new');
    const field = page.getByRole('textbox', { name: 'Measurement date', exact: true });
    await expect(field).toHaveValue(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
    await field.fill(await localInput(page, daysAgo(-1)));
    await driver.button('Continue').click();
    await expect(page.getByText('The measurement date cannot be in the future.')).toBeVisible();
    const minuteBeforeClick = await dateFieldText(page, daysAgo(0));
    await driver.button('Use now').click();
    const minuteAfterClick = await dateFieldText(page, daysAgo(0));
    await expect(field).toHaveValue(new RegExp(`^(${minuteBeforeClick}|${minuteAfterClick})$`));
    await field.fill(await localInput(page, daysAgo(2)));
    await driver.button('Open calendar for Measurement date').click();
    await expect(page.getByRole('dialog', { name: 'Choose a date' })).toBeVisible();
    await driver.saveProofScreenshot('backoffice-debt-and-fines-s19-date.png', {
      maskSelectors: ['[role="dialog"][aria-label="Choose a date"] > *'],
    });
    await page.keyboard.press('Escape');

    await reviewRound(driver);
    await expect(driver.row('fine-round-fined', 'DfAnna')).toContainText('-€7,00');
    await expect(driver.row('fine-round-fined', 'DfAnna')).toContainText('-€9,00');
    await expect(driver.row('fine-round-warned', 'DfEva')).toContainText('-€12,00');
    await expect(page.getByText('DfFinn')).toHaveCount(0);
    await expect(page.getByText('DfLate')).toHaveCount(0);
    await driver.button('Continue').click();
    await expect(page.getByText('The next round starts from now')).toBeVisible();
    await driver.button('Hand out round').click();
    await expect(driver.heading(/^Fine round of/, { level: 1 })).toBeVisible();

    const posts = requests.filter(({ method }) => method === 'POST');
    expect(posts.map(({ path }) => path)).toEqual(['/fines/handouts', '/fines/notify']);
    expect(posts[0]!.body).toMatchObject({ userIds: [anna.id] });
    expect(posts[1]!.body).toMatchObject({ userIds: [eva.id] });
    for (const [name, balance, fines, warnings] of [
      ['Anna', -1600, 1, 0],
      ['Eva', -1200, 0, 1],
      ['Finn', 200, 0, 0],
      ['Late', -2000, 0, 0],
    ] as const) {
      const debt = await scenario.inspectDebt(email(name));
      expect(debt.balanceCents, name).toBe(balance);
      expect(sentCount(debt, 'UserGotFined'), name).toBe(fines);
      expect(sentCount(debt, 'UserWillGetFined'), name).toBe(warnings);
    }
  });
});

function localInput(page: Page, iso: string): Promise<string> {
  return page.evaluate((value) => {
    const parts = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Amsterdam',
      dateStyle: 'short',
      timeStyle: 'short',
    });
    return parts.format(new Date(value)).replace(' ', 'T');
  }, iso);
}

async function dateFieldText(page: Page, iso: string): Promise<string> {
  const [day, time] = (await localInput(page, iso)).split('T') as [string, string];
  return `${day.split('-').reverse().join('/')} ${time}`;
}
