import { test as base, expect, type Locator } from '@playwright/test';
import {
  ActivityDriver,
  idOf,
  INVOICE,
  LABELS,
  OTHER,
  plain,
  POINT_OF_SALE,
  REQUEST,
  signed,
  type FixtureEntry,
  type LedgerKind,
} from '../../drivers/activity-drivers';
import { PROOF_TIME } from '../../fixtures/proof';
import { scenario } from '../../fixtures/scenario';

const test = base.extend<{ activity: ActivityDriver }>({
  activity: async ({ page }, run) => {
    await scenario.reset();
    await page.clock.setFixedTime(new Date(PROOF_TIME));
    await run(new ActivityDriver(page));
  },
});
test.use({ trace: 'off', video: 'off' });
test.setTimeout(90_000);

const email = 'activity@example.test';
const reportLabel = 'Don’t recognise this purchase?';

async function purchaseReport(a: ActivityDriver) {
  const link = a.dialog().getByRole('link', { name: reportLabel, exact: true });
  await expect(link).toBeVisible();
  const draft = new URL((await link.getAttribute('href'))!);
  expect(draft.protocol).toBe('mailto:');
  expect(decodeURIComponent(draft.pathname)).toBe('treasurer+wallet@example.test');
  return draft.searchParams;
}

const newestFirst = (entries: FixtureEntry[]) => [...entries].reverse();
const only = (entries: FixtureEntry[], kind: LedgerKind) => {
  const found = entries.find((entry) => entry.kind === kind);
  if (!found) throw new Error(`Fixture has no ${kind} entry`);
  return found;
};

async function expectRow(a: ActivityDriver, index: number, entry: FixtureEntry) {
  const row = a.rows().nth(index);
  await expect(row).toContainText(LABELS[entry.kind]);
  await expect(row).toContainText(signed(entry.cents));
}

async function expectAlignedCurrency(rows: Locator, amounts: string[], cardEdges?: { left: number; right: number }) {
  const coordinates = await Promise.all(amounts.map(async (formatted) => {
    const row = rows.filter({ hasText: formatted });
    const amount = row.getByText(formatted, { exact: true });
    await expect(amount).toBeVisible();
    const glyphs = await amount.evaluate((element) => {
      const bounds = (pattern: RegExp) => {
        const range = document.createRange();
        const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = text.nextNode(); node !== null; node = text.nextNode()) {
          const index = node.textContent?.search(pattern) ?? -1;
          if (index < 0) continue;
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          return range.getBoundingClientRect();
        }
        throw new Error(`Missing currency glyph matching ${pattern}`);
      };
      return { euro: bounds(/€/).left, lastDigit: bounds(/\d$/).right };
    });
    const surface = await row.getByRole('button').evaluate((element) => {
      const { left, right, height } = element.getBoundingClientRect();
      const copyLeft = element.firstElementChild!.getBoundingClientRect().left;
      const heading = element.closest('section')?.querySelector('h2');
      const dayLeft = heading
        ? heading.getBoundingClientRect().left + parseFloat(getComputedStyle(heading).paddingLeft)
        : undefined;
      return { left, right, height, copyLeft, dayLeft, rem: parseFloat(getComputedStyle(document.documentElement).fontSize) };
    });
    expect(surface.height).toBeCloseTo(surface.rem * 4, 0);
    expect(surface.right - glyphs.lastDigit).toBeCloseTo(surface.rem * 0.75, 0);
    expect(surface.copyLeft - surface.left).toBeCloseTo(surface.rem * 0.75, 0);
    if (surface.dayLeft !== undefined) expect(surface.copyLeft).toBeCloseTo(surface.dayLeft, 0);
    if (cardEdges) {
      expect(surface.copyLeft).toBeCloseTo(cardEdges.left, 0);
      expect(glyphs.lastDigit).toBeCloseTo(cardEdges.right, 0);
    }
    return glyphs;
  }));
  const first = coordinates[0]!;
  for (const { euro, lastDigit } of coordinates.slice(1)) {
    expect(euro).toBeCloseTo(first.euro, 0);
    expect(lastDigit).toBeCloseTo(first.lastDigit, 0);
  }
}

const mailAmount = (cents: number) => plain(cents).replace('\u00a0', '');

async function settleDialog(a: ActivityDriver) {
  await a
    .dialog()
    .evaluate((element) =>
      Promise.all(
        element
          .getAnimations({ subtree: true })
          .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
          .map((animation) => animation.finished),
      ),
    );
}

async function expectAmountOnRight(a: ActivityDriver) {
  await settleDialog(a);
  const label = (await a.dialog().getByText('Amount', { exact: true }).boundingBox())!;
  const amount = (await a.dialog().getByTestId('detail-amount').boundingBox())!;
  const heading = (await a.dialog().getByRole('heading').boundingBox())!;
  expect(amount.x).toBeGreaterThan(label.x + label.width);
  expect(amount.y + amount.height / 2).toBeCloseTo(label.y + label.height / 2, -1);
  expect(amount.x + amount.width).toBeCloseTo(heading.x + heading.width, 0);
}

async function expectSharedAmountColumn(amounts: Locator) {
  const edges = await amounts.evaluateAll((elements) =>
    elements.map((element) => {
      const range = document.createRange();
      const measure = (pattern: RegExp) => {
        const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = text.nextNode(); node !== null; node = text.nextNode()) {
          const index = node.textContent?.search(pattern) ?? -1;
          if (index < 0) continue;
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          return range.getBoundingClientRect();
        }
        throw new Error(`Missing glyph matching ${pattern}`);
      };
      return { euro: measure(/€/).left, lastDigit: measure(/\d(?!.*\d)/).right };
    }),
  );
  expect(edges.length).toBeGreaterThan(1);
  for (const { euro, lastDigit } of edges.slice(1)) {
    expect(euro).toBeCloseTo(edges[0]!.euro, 0);
    expect(lastDigit).toBeCloseTo(edges[0]!.lastDigit, 0);
  }
}

async function expectTextWrapsWithin(locator: Locator, boundary: Locator) {
  await expect(locator).toBeVisible();
  const lines = await locator.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return Array.from(range.getClientRects(), ({ left, top, right }) => ({ left, top, right }));
  });
  const bounds = (await boundary.boundingBox())!;
  expect(new Set(lines.map(({ top }) => top)).size).toBeGreaterThan(1);
  for (const { left, right } of lines) {
    expect(left).toBeGreaterThanOrEqual(bounds.x);
    expect(right).toBeLessThanOrEqual(bounds.x + bounds.width);
  }
}

async function expectBalancesConsistent(id: number) {
  expect((await scenario.verifyBalances(id)).ok).toBe(true);
}

test('S1: history is newest first, grouped by day', async ({ activity: a, page }) => {
  const user = await a.arrange(email);
  const { entries } = await a.history(user.id, '--mixed', '5');
  expect(entries.map((e) => e.kind)).toEqual(['purchase', 'topUp', 'purchase', 'topUp', 'purchase']);
  await a.signIn(user);
  await page.setViewportSize({ width: 1280, height: 720 });
  await a.openActivity();
  const pageHeading = page.getByRole('main').getByRole('heading', { level: 1 });
  await expect(pageHeading).toHaveCount(1);
  await expect(pageHeading).toHaveText('Activity');
  await expect(a.card().getByRole('heading', { level: 1 })).toHaveText('Activity');
  const dayLabels = await page.evaluate((timestamps) => {
    const today = new Date().toDateString();
    return [...new Set(timestamps.map((ts) => new Date(ts).toDateString() === today ? 'Today' : 'Yesterday'))];
  }, newestFirst(entries).map((entry) => entry.createdAt));
  await expect(a.rows()).toHaveCount(5);
  for (const [index, entry] of newestFirst(entries).entries()) await expectRow(a, index, entry);
  await expect(a.dayHeadings()).toHaveText(dayLabels);
  await a.proof('activity-list');
  const amounts = newestFirst(entries).map(({ cents }) => signed(cents));
  const expectHistoryAlignment = async () => {
    const title = (await pageHeading.boundingBox())!;
    const period = (await a.period().boundingBox())!;
    await expectAlignedCurrency(a.rows(), amounts, { left: title.x, right: period.x + period.width });
  };
  await expectHistoryAlignment();

  const firstRow = a.rows().first().getByRole('button');
  const background = () => firstRow.evaluate((element) => getComputedStyle(element).backgroundColor);
  const resting = await background();
  await firstRow.hover({ position: { x: 4, y: 30 } });
  await expect.poll(background).not.toBe(resting);
  await firstRow.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  const hovered = await background();
  await page.mouse.down();
  await expect.poll(background).not.toBe(hovered);
  await page.mouse.move(0, 0);
  await page.mouse.up();

  const desktopCard = (await a.card().boundingBox())!;
  expect(desktopCard.width).toBe(768);
  expect(desktopCard.x).toBe(256);
  await page.setViewportSize({ width: 800, height: 720 });
  const tabletCard = (await a.card().boundingBox())!;
  expect(tabletCard.width).toBe(752);
  expect(tabletCard.x).toBe(24);
  await page.setViewportSize({ width: 390, height: 844 });
  const phoneCard = (await a.card().boundingBox())!;
  const title = (await pageHeading.boundingBox())!;
  const period = (await a.period().boundingBox())!;
  expect(phoneCard.width).toBe(358);
  expect(phoneCard.x).toBe(16);
  expect(title.x + title.width).toBeLessThan(period.x);
  expect(title.y + title.height / 2).toBeCloseTo(period.y + period.height / 2, 0);
  await expectHistoryAlignment();
  await page.setViewportSize({ width: 320, height: 844 });
  await expectHistoryAlignment();
  await a.period().press('Tab');
  await expect(firstRow).toBeFocused();
  await expect(firstRow).toHaveCSS('outline-width', '2px');
  await expectBalancesConsistent(user.id);
});

test('S2: the member pages through older and newer entries in groups of 20', async ({ activity: a, page }) => {
  const user = await a.arrange(email);
  const { entries } = await a.history(user.id, '--count', '45');
  const ordered = newestFirst(entries);
  await a.signIn(user);
  await a.openActivity();
  await expect(a.rows()).toHaveCount(20);
  await expect(a.pageStatus(1, 3)).toBeVisible();
  await expectRow(a, 0, ordered[0]!);
  await expectRow(a, 19, ordered[19]!);
  await expect(a.pages().getByRole('button', { name: 'Newer' })).toBeDisabled();
  const desktop = page.viewportSize()!;
  for (const viewport of [{ width: 390, height: 664 }, { width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(viewport);
    await a.expectFitsWindow();
  }
  await page.setViewportSize(desktop);
  await a.proof('activity-paged');
  await a.rows().last().scrollIntoViewIfNeeded();
  expect(await a.listScroll()).toBeGreaterThan(0);
  await a.pages().getByRole('button', { name: 'Older' }).click();
  await expect(page).toHaveURL(/[?&]page=2/);
  await expect(a.pageStatus(2, 3)).toBeVisible();
  await expect(a.rows()).toHaveCount(20);
  expect(await a.listScroll(), 'a new page starts at its newest entry').toBe(0);
  await expectRow(a, 0, ordered[20]!);
  await expectRow(a, 19, ordered[39]!);
  await a.pages().getByRole('button', { name: 'Older' }).click();
  await expect(page).toHaveURL(/[?&]page=3/);
  await expect(a.rows()).toHaveCount(5);
  await expectRow(a, 0, ordered[40]!);
  await expectRow(a, 4, ordered[44]!);
  await expect(a.pages().getByRole('button', { name: 'Older' })).toBeDisabled();
  await page.goBack();
  await expect(page).toHaveURL(/[?&]page=2/);
  await expect(a.pageStatus(2, 3)).toBeVisible();
  await expectRow(a, 0, ordered[20]!);
  const opener = a.rows().nth(17).getByRole('button');
  await opener.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const scroll = await a.listScroll();
  expect(scroll).toBeGreaterThan(0);
  await opener.click();
  await expect(a.dialog()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  expect(await a.listScroll()).toBe(scroll);
  await expect(a.pageStatus(2, 3)).toBeVisible();
  await page.goBack();
  await expect(a.pageStatus(1, 3)).toBeVisible();
  await a.openActivity('?page=4');
  await expect(a.tab.getByText('There is nothing on this page')).toBeVisible();
  await expect(a.rows()).toHaveCount(0);
  await a.link('Go to the first page').click();
  await expect(page).toHaveURL(/[?&]page=1/);
  await expectRow(a, 0, ordered[0]!);

  await page.context().addCookies([{ name: 'sudosos_locale', value: 'nl', url: page.url() }]);
  await page.setViewportSize({ width: 320, height: 720 });
  await a.openActivity('?page=3');
  const history = page.getByRole('region', { name: 'Activiteit', exact: true });
  const pager = history.getByRole('navigation', { name: "Pagina's" });
  const newer = pager.getByRole('button', { name: 'Nieuwer' });
  const older = pager.getByRole('button', { name: 'Ouder' });
  await expect(pager.getByText('Pagina 3 van 3')).toBeVisible();
  await expect(older).toBeDisabled();
  await newer.click();
  await expect(page).toHaveURL(/[?&]page=2/);
  const status = pager.getByText('Pagina 2 van 3');
  await expect(status).toBeVisible();

  const inset = (await history.boundingBox())!;
  for (const control of [newer, status, older]) {
    const bounds = (await control.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(inset.x);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(inset.x + inset.width);
  }
  expect(await page.locator('html').evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  await older.click();
  await expect(page).toHaveURL(/[?&]page=3/);
  await expect(pager.getByText('Pagina 3 van 3')).toBeVisible();
});

test('S3: every kind of entry has its own label and sign', async ({ activity: a }) => {
  const user = await a.arrange(email);
  const { entries } = await a.history(user.id, '--kinds');
  const kinds = new Set(entries.map((e) => e.kind));
  expect([...kinds].sort()).toEqual(Object.keys(LABELS).sort());
  await a.signIn(user);
  await a.openActivity();
  await expect(a.rows()).toHaveCount(entries.length);
  for (const entry of entries) {
    const positive = ['topUp', 'paymentRequest', 'cardPayment', 'invoice', 'finesWaived', 'transferIn', 'manualCredit'];
    expect(entry.cents > 0, `${entry.kind} sign`).toBe(positive.includes(entry.kind));
    await expect(a.row(entry.kind, entry.cents), entry.kind).toHaveCount(1);
  }
  const manual = entries.filter((e) => e.kind === 'manualCredit' || e.kind === 'manualDebit');
  await expect(a.rows().filter({ hasText: 'Correction' })).toHaveCount(manual.length);
  const forYou = only(entries, 'purchaseForYou');
  await expect(a.row('purchaseForYou', forYou.cents)).toContainText(`entered by ${OTHER}`);
  for (const kind of ['purchase', 'purchaseForYou'] as const) {
    await expect(a.row(kind, only(entries, kind).cents)).not.toContainText('Paid by card');
  }
  const cardPurchase = entries.find((e) => e.kind === 'purchase' && e.cents === -only(entries, 'cardPayment').cents);
  expect(cardPurchase).toBeDefined();
  await expect(a.row('purchase', cardPurchase!.cents)).toContainText('Paid by card');
  await expect(a.row('purchase', cardPurchase!.cents)).not.toContainText('entered by');
  await expectBalancesConsistent(user.id);
});

test("S4: each transfer opens its detail, and closing keeps the member's place", async ({ activity: a, page }) => {
  const user = await a.arrange(email);
  const { entries } = await a.history(user.id, '--kinds');
  const card = only(entries, 'cardPayment');
  const fine = only(entries, 'fine');
  const checks: Partial<Record<LedgerKind, () => Promise<void>>> = {
    topUp: async () => {
      await a.expectField('Added on', /\d/);
      await a.expectField('From', 'iDEAL or card');
      await expect(a.dialog()).not.toContainText('pi_');
      const amount = signed(only(entries, 'topUp').cents);
      await expect(a.dialog().getByText(amount, { exact: true })).toHaveCount(1);
      await a.proof('activity-top-up');
    },
    paymentRequest: async () => {
      await a.expectField('Request', REQUEST);
      await a.expectField('Paid on', /\d/);
      await a.expectField('From', 'Payment request');
      await expect(a.dialog()).not.toContainText('fulfilled externally');
      await expect(a.dialog()).not.toContainText('pi_');
    },
    cardPayment: async () => {
      const paired = entries.filter((entry) => entry.kind === 'purchase' && entry.cents === -card.cents);
      expect(paired).toHaveLength(1);
      const purchase = paired[0]!;
      await expect(a.dialog().getByText(/so your balance did not change/)).toBeVisible();
      await expect(a.dialog()).not.toContainText('Terminal Payment');
      const paidFor = a.dialog().getByRole('button', { name: new RegExp(`^${LABELS.purchase}`) });
      await expect(paidFor).toBeVisible();
      await a.proof('activity-card-payment');
      await paidFor.click();
      await expect(page).toHaveURL((url) => url.searchParams.get('entry') === purchase.key);
      await expect(a.detailHeading(LABELS.purchase)).toBeVisible();
      await expect(a.dialog().getByTestId('purchase-total')).toHaveText(plain(purchase.cents));
      expect((await purchaseReport(a)).get('body')).not.toContain('Entered by:');
    },
    invoice: async () => {
      await a.expectField('Reference', INVOICE);
      await a.expectField('Description', 'Scenario invoice');
      await a.expectField('Status', new RegExp(`^Reversed\\s*This invoice was cancelled\\..*“Invoice ${INVOICE} reversed” entry\\.$`));
      await expect(a.dialog().getByText('The purchases on this invoice are paid by bank transfer, so their total was added to your balance.')).toBeVisible();
      await expect(a.dialog()).not.toContainText('Invoice Transfer');
    },
    invoiceCredit: async () => {
      await a.expectField('Invoice', `Reverses invoice ${INVOICE}`);
      await expect(a.dialog().getByRole('button', { name: `Reverses invoice ${INVOICE}`, exact: true })).toBeVisible();
      await a.expectField('Description', 'Scenario invoice');
      await expect(a.dialog()).not.toContainText('Deletion of Invoice');
    },
    payout: async () => {
      await a.expectField('Paid out on', /\d/);
      await a.expectField('Requested on', /\d/);
      await a.expectField('To', 'Your bank account');
      await expect(a.dialog()).not.toContainText('NL00TEST');
      await expect(a.dialog()).not.toContainText('Payout Request');
    },
    fine: async () => {
      await a.expectField('Fined on', /\d/);
      await expect(a.dialog().getByTestId('detail-amount')).toHaveAttribute('data-cents', String(fine.cents));
      await a.expectField('Why', /^SudoSOS checks balances on set dates\. You were €5 or more in debt on two checks in a row.* the bigger the fine\.$/);
      await a.expectField('Details', /^Fine for balance of .+ on .+\.$/);
      await a.expectField('Avoid a fine', 'Keep your balance above zero. You can top up at any time.');
      await a.expectField('Waivers', /separate “Fines waived” entry/);
      await expect(a.dialog()).not.toContainText(/threshold/i);
      await a.proof('activity-fine');
    },
    finesWaived: async () => {
      await a.expectField('Waived on', /\d/);
      await expect(a.dialog().getByText('The organisation waived these fines in full. This amount was added back to your balance.')).toBeVisible();
      await a.expectField('For these fines', new RegExp(`^Fine of .+€\\s−${(-fine.cents / 100).toFixed(2).replace('.', '\\.')}$`));
      await expect(a.dialog().getByText('Waived amount')).toHaveCount(0);
      await expect(a.dialog()).not.toContainText('Waived fines');
    },
    inactivityFee: async () => {
      await a.expectField('Charged on', /\d/);
      await a.expectField('Why', /^There was money on your account, but no purchases or top-ups for three years\..* never puts you in debt\.$/);
      await a.expectField('Avoid this fee', 'Make a purchase or top up at least once every three years.');
      await expect(a.dialog()).not.toContainText('InactiveAdministrativeCost');
    },
    transferIn: async () => {
      await a.expectField('Received on', /\d/);
      await a.expectField('From', OTHER);
      await a.expectField('Description', 'Thanks for the drinks');
    },
    transferOut: async () => {
      await a.expectField('Sent on', /\d/);
      await a.expectField('To', OTHER);
      await a.expectField('Description', 'Your share of the pizza');
    },
    manualCredit: async () => {
      await a.expectField('From', 'Balance correction');
      await a.expectField('Reason given', 'Opening correction');
    },
    manualDebit: async () => {
      await a.expectField('To', 'Balance correction');
      await a.expectField('Reason given', 'Scenario debt');
    },
  };
  await a.signIn(user);
  await a.openActivity();
  await expect(a.rows()).toHaveCount(entries.length);
  const positions: number[] = [];
  for (const entry of entries.filter((e) => e.key.startsWith('transfer-'))) {
    const check = checks[entry.kind];
    expect(check, `${entry.kind} has a detail check`).toBeDefined();
    const row = a.row(entry.kind, entry.cents);
    await row.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const scrolled = await a.listScroll();
    positions.push(scrolled);
    await row.getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`entry=${entry.key}`));
    await expect(a.dialog()).toBeVisible();
    await expect(a.detailHeading(LABELS[entry.kind])).toBeVisible();
    await expect(a.dialog().getByTestId('detail-amount')).toHaveText(signed(entry.cents));
    await expectAmountOnRight(a);
    await expect(a.dialog().getByRole('link', { name: reportLabel })).toHaveCount(0);
    await check!();
    if (entry.kind === 'cardPayment') {
      await page.goBack();
      await expect(a.dialog()).toHaveCount(0);
    } else await a.closeDialog();
    await expect(row.getByRole('button')).toBeFocused();
    expect(a.searchParam('entry')).toBeNull();
    expect(a.searchParam('page') ?? '1').toBe('1');
    await expect(a.pages()).toHaveCount(0);
    expect(await a.listScroll(), `${entry.kind} scroll`).toBe(scrolled);
  }
  expect(Math.max(...positions), 'some rows were opened scrolled down').toBeGreaterThan(0);
  const request = only(entries, 'paymentRequest');
  await a.row('paymentRequest', request.cents).getByRole('button').click();
  await expect(a.detailHeading(LABELS.paymentRequest)).toBeVisible();
  await a.proof('activity-transfer');
  await expectBalancesConsistent(user.id);
});

test('S5: a purchase across two containers shows one product list', async ({ activity: a, page }) => {
  const user = await a.arrange(email);
  const { entries, sellers } = await a.history(user.id, '--two-sellers');
  const purchase = only(entries, 'purchase');
  expect(sellers).toHaveLength(2);
  await a.signIn(user);
  await a.openActivity();
  await expect(a.rows()).toHaveCount(1);
  const requests = a.recordApiRequests();
  await a.row('purchase', purchase.cents).getByRole('button').click();
  await expect(a.dialog().getByTestId('purchase-total')).toHaveText(plain(purchase.cents));
  requests.stop();
  expect(requests.requests).toEqual([`GET /transactions/${idOf(purchase.key)}`]);
  const dialog = a.dialog();
  await expect(a.detailHeading(`Purchase at ${POINT_OF_SALE}`)).toBeVisible();
  await expect(dialog.getByText(POINT_OF_SALE)).toHaveCount(1);
  await expect(dialog.getByRole('heading')).toHaveCount(1);
  await a.expectField('Time', /\d/);
  const products = dialog.getByRole('list', { name: 'Products' });
  await expect(dialog.getByRole('list')).toHaveCount(1);
  const lines = products.getByRole('listitem');
  await expect(lines).toHaveCount(2);
  const cola = lines.filter({ hasText: 'Cola' });
  const crisps = lines.filter({ hasText: 'Crisps' });
  await expect(cola).toContainText('Quantity 2');
  await expect(cola.getByText(`${plain(150)} each`, { exact: true })).toBeVisible();
  await expect(cola.getByTestId('line-total')).toHaveText(plain(300));
  await expect(crisps).toContainText('Quantity 1');
  await expect(crisps).not.toContainText('each');
  await expect(crisps.getByTestId('line-total')).toHaveText(plain(90));
  const receiptAmounts = dialog.locator('[data-testid="line-total"], [data-testid="purchase-total"]');
  await expect(receiptAmounts).toHaveCount(3);
  await expectSharedAmountColumn(receiptAmounts);
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await expectSharedAmountColumn(receiptAmounts);
  await page.setViewportSize(desktop);
  for (const internalLabel of [...sellers!, 'Drinks shelf', 'Snacks shelf', 'Point of sale']) {
    await expect(dialog).not.toContainText(internalLabel);
  }
  await expect(dialog.getByTestId('detail-amount')).toHaveCount(0);
  expect(purchase.cents).toBe(-390);
  const report = await purchaseReport(a);
  expect(report.get('subject')).toBe(`[FLAGGED TRANSACTION] Purchase #${idOf(purchase.key)}`);
  const body = report.get('body');
  expect(body).toContain(`Receipt #${idOf(purchase.key)}`);
  expect(body).toContain(`Date and time: ${await dialog.locator('time').innerText()}`);
  expect(body).toContain(`Purchase at ${POINT_OF_SALE}`);
  expect(body).toContain(`2 × Cola (${mailAmount(150)} each) — ${mailAmount(300)}`);
  expect(body).toContain(`1 × Crisps (${mailAmount(90)} each) — ${mailAmount(90)}`);
  expect(body).toContain(`Total: ${mailAmount(purchase.cents)}`);
  expect(body).toContain('Add any details');
  expect(body).not.toContain('Entered by:');
  await a.proof('activity-purchase');
  expect(page.url()).toContain(`entry=${purchase.key}`);
  await a.openActivity(`?page=2&entry=${purchase.key}`);
  await expect(a.detailHeading(`Purchase at ${POINT_OF_SALE}`)).toBeVisible();
  await expect(lines).toHaveCount(2);
  await expect(a.dialog().getByTestId('detail-amount')).toHaveCount(0);
  await expect(a.dialog().getByTestId('purchase-total')).toHaveText(plain(purchase.cents));
  expect((await purchaseReport(a)).toString()).toBe(report.toString());
  await a.closeDialog();
  await expect(a.tab.getByRole('heading', { name: 'Activity', level: 1, exact: true })).toBeFocused();
  await expect(a.tab.getByText('There is nothing on this page')).toBeVisible();
});

test('S6: a purchase entered by another member names who entered it', async ({ activity: a, page }) => {
  const user = await a.arrange(email);
  const { entries } = await a.history(user.id, '--for-you', '--months', '2');
  const purchase = only(entries, 'purchaseForYou');
  await a.signIn(user);
  await a.openActivity();
  const row = a.row('purchaseForYou', purchase.cents);
  await expect(row).toContainText(`entered by ${OTHER}`);
  await row.getByRole('button').click();
  await a.expectField('Entered by', OTHER);
  await expect(a.dialog().getByText(/^Someone else put this purchase on your account\. That is normal when they order for you/)).toBeVisible();
  await expect(a.dialog().getByTestId('purchase-total')).toHaveText(plain(purchase.cents));
  const report = await purchaseReport(a);
  expect(report.get('subject')).toBe(`[FLAGGED TRANSACTION] Purchase #${idOf(purchase.key)}`);
  expect(report.get('body')).toContain(`Entered by: ${OTHER}`);
  await a.proof('activity-purchase-for-you');

  await page.context().addCookies([{ name: 'sudosos_locale', value: 'nl', url: page.url() }]);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });

  const pointOfSale = 'Studentengezelligheidsverenigingsborrel';
  const product = 'Paprikachipsmetgerooktezeezoutkruiden';
  const purchaseId = idOf(purchase.key);
  await page.route('**/financial-mutations?*', async (route) => {
    const response = await route.fetch();
    const history: { records: { type: string; mutation?: { id: number; pointOfSale?: { name: string } } }[] } =
      await response.json();
    const match = history.records.find(({ type, mutation }) => type === 'transaction' && mutation?.id === purchaseId);
    match!.mutation!.pointOfSale!.name = pointOfSale;
    await route.fulfill({ response, json: history });
  });
  await page.route(`**/transactions/${purchaseId}`, async (route) => {
    const response = await route.fetch();
    const detail: { pointOfSale: { name: string }; subTransactions: { subTransactionRows: { product: { name: string } }[] }[] } =
      await response.json();
    detail.pointOfSale.name = pointOfSale;
    detail.subTransactions[0]!.subTransactionRows[0]!.product.name = product;
    await route.fulfill({ response, json: detail });
  });

  await a.openActivity();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  const title = `Aankoop bij ${pointOfSale}`;
  const dutchRow = page.getByRole('button', { name: new RegExp(title) });
  await expect(page.getByRole('heading', { name: 'Activiteit', level: 1, exact: true })).toBeVisible();
  await expect.poll(() => page.getByRole('heading', { level: 2 }).count()).toBeGreaterThanOrEqual(2);
  const dutchRows = page.getByRole('region', { name: 'Activiteit', exact: true }).getByRole('listitem');
  await expect(dutchRows).toHaveCount(entries.length);
  await expectAlignedCurrency(dutchRows, ['€\u00a0−0,90', '€\u00a02,00', '€\u00a01,00']);
  const period = page.getByRole('combobox', { name: 'Periode' });
  await expect(period).toBeVisible();
  expect((await period.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const rowTitle = dutchRow.getByText(title, { exact: true });
  await expect(rowTitle).toHaveCSS('text-overflow', 'ellipsis');
  await expect(rowTitle).toHaveCSS('white-space', 'nowrap');
  await expect(rowTitle).toHaveAttribute('title', title);
  expect(await rowTitle.evaluate((element) => element.scrollWidth)).toBeGreaterThan(
    await rowTitle.evaluate((element) => element.clientWidth),
  );
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBe(320);
  await a.proof('activity-list-nl-dark-320', { currentWidthOnly: true });

  await dutchRow.click();
  const dialog = a.dialog(title);
  const heading = a.detailHeading(title);
  await expectTextWrapsWithin(heading, dialog);
  await expectTextWrapsWithin(dialog.getByText(product, { exact: true }), dialog.getByRole('listitem'));
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBe(0);
  expect(box.width).toBe(320);
  expect(box.y + box.height).toBeCloseTo(720, 0);
  expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  const close = dialog.getByRole('button', { name: 'Sluiten' });
  expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const dutchLink = dialog.getByRole('link', { name: 'Herken je deze aankoop niet?' });
  await expect(dutchLink).toBeVisible();
  expect((await dutchLink.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const dutchReport = new URL((await dutchLink.getAttribute('href'))!).searchParams;
  expect(dutchReport.get('subject')).toBe(`[FLAGGED TRANSACTION] Aankoop #${purchaseId}`);
  expect(dutchReport.get('body')).toContain(`Ingevoerd door: ${OTHER}`);
  await a.proof('activity-purchase-nl-dark-320', { currentWidthOnly: true });
  await close.click();
  await expect(dutchRow).toBeFocused();
});

test('S7: an entry link opens on top of page 1 and hides what is not yours', async ({ activity: a, page }) => {
  const user = await a.arrange(email);
  const fixture = await a.history(user.id, '--count', '25', '--foreign', '--deleted');
  const own = fixture.entries[1]!;
  expect(own.kind).toBe('manualCredit');
  await a.signIn(user);
  const requests = a.recordApiRequests();
  const detailUrl = `**/transfers/${idOf(own.key)}`;
  let releaseDetail: (() => void) | undefined;
  const detailReady = new Promise<void>((resolve) => { releaseDetail = resolve; });
  await page.route(detailUrl, async (route) => {
    await detailReady;
    await route.continue();
  }, { times: 1 });
  try {
    await a.openActivity(`?entry=${own.key}`);
    await expect(a.detailHeading('Loading entry')).toBeVisible();
  } finally {
    releaseDetail?.();
  }
  await expect(a.detailHeading('Correction')).toBeVisible();
  await expect(a.dialog().getByTestId('detail-amount')).toHaveText(signed(own.cents));
  expect(requests.requests).toContain(`GET /transfers/${idOf(own.key)}`);
  await a.closeDialog();
  await expect(a.pageStatus(1, 2)).toBeVisible();
  await expect(a.rows()).toHaveCount(20);
  await expect(a.row('manualCredit', own.cents)).toHaveCount(0);

  const copies: string[] = [];
  const statuses = new Set<number>();
  const checkMissing = async (id: number) => {
    const answer = page.waitForResponse((res) => new URL(res.url()).pathname.endsWith(`/transfers/${id}`));
    await a.openActivity(`?entry=transfer-${id}`);
    const status = (await answer).status();
    expect([403, 404]).toContain(status);
    statuses.add(status);
    await expect(a.notFound()).toBeVisible();
    await expect(a.dialog().getByTestId('detail-amount')).toHaveCount(0);
    await expect(a.dialog().getByRole('term')).toHaveCount(0);
    copies.push((await a.dialog().innerText()).trim());
  };
  await checkMissing(fixture.foreignTransfer!);
  await checkMissing(fixture.deletedTransfer!);
  for (const status of [403, 404]) {
    if (statuses.has(status)) continue;
    const id = fixture.deletedTransfer!;
    await page.route(`**/transfers/${id}`, (route) => route.fulfill({ status, json: { message: 'Unavailable' } }));
    await checkMissing(id);
    await page.unroute(`**/transfers/${id}`);
  }
  expect([...statuses].sort()).toEqual([403, 404]);
  expect(new Set(copies).size).toBe(1);
  requests.stop();
});

test('S8: picking a month narrows the history, and clearing it restores everything', async ({ activity: a, page }) => {
  const user = await a.arrange(email);
  const { entries } = await a.history(user.id, '--months', '3');
  expect(entries).toHaveLength(3);
  await a.signIn(user);
  await a.openActivity();
  await expect(a.rows()).toHaveCount(3);
  const month = new Date(entries[1]!.createdAt);
  const [year, index] = [month.getFullYear(), month.getMonth()];
  const label = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(new Date(year, index, 1));
  await a.choosePeriod(label);
  await expect(page).toHaveURL(/fromDate=/);
  const [fromDate, tillDate] = [a.searchParam('fromDate')!, a.searchParam('tillDate')!];
  expect(fromDate).toMatch(/T00:00:00[+-]\d\d:\d\d$/);
  expect(tillDate).toMatch(/T00:00:00[+-]\d\d:\d\d$/);
  expect(new Date(fromDate).getTime()).toBe(new Date(year, index, 1).getTime());
  expect(new Date(tillDate).getTime()).toBe(new Date(year, index + 1, 1).getTime());
  await expect(a.rows()).toHaveCount(1);
  await expectRow(a, 0, entries[1]!);
  await a.choosePeriod('All time');
  await expect(a.rows()).toHaveCount(3);
  expect(a.searchParam('fromDate')).toBeNull();
  expect(a.searchParam('tillDate')).toBeNull();
});

test('S9: the home preview shows the same rows and links to all activity', async ({ activity: a, page }) => {
  const user = await a.arrange(email);
  const { entries } = await a.history(user.id, '--mixed', '6');
  const newest = newestFirst(entries).slice(0, 5);
  await a.signIn(user);
  await expect(a.homeRows()).toHaveCount(5);
  for (const [index, entry] of newest.entries()) {
    await expect(a.homeRows().nth(index)).toContainText(LABELS[entry.kind]);
    await expect(a.homeRows().nth(index)).toContainText(signed(entry.cents));
  }
  const amounts = newest.map(({ cents }) => signed(cents));
  const heading = page.getByRole('heading', { name: 'Recent activity', exact: true });
  const seeAll = a.link('See all activity');
  await page.setViewportSize({ width: 1280, height: 844 });
  const desktopTitle = (await heading.boundingBox())!;
  const seeAllBox = (await seeAll.boundingBox())!;
  await expectAlignedCurrency(a.homeRows(), amounts, { left: desktopTitle.x, right: seeAllBox.x + seeAllBox.width });
  const phoneHeading = page.getByRole('heading', { name: 'Last purchase', exact: true });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(a.homeRows()).toHaveCount(1);
    const title = (await phoneHeading.boundingBox())!;
    const card = (await phoneHeading.locator('..').boundingBox())!;
    await expect(a.link('See more')).toBeVisible();
    await expectAlignedCurrency(a.homeRows(), amounts.slice(0, 1), {
      left: title.x,
      right: card.x + card.width - (title.x - card.x),
    });
  }
  await a.link('See more').click();
  await expect(page).toHaveURL(/\/activity(\?|$)/);
  await expect(a.rows()).toHaveCount(6);
  for (const [index, entry] of newest.entries()) await expectRow(a, index, entry);
  await a.open('/');
  const homeUrl = page.url();
  const firstRow = a.homeRows().first().getByRole('button');
  await firstRow.focus();
  const scrollY = await page.evaluate(() => window.scrollY);
  await firstRow.press('Enter');
  await expect(a.detailHeading(LABELS[newest[0]!.kind])).toBeVisible();
  await expect(page).toHaveURL(homeUrl);
  await a.closeDialog();
  await expect(page).toHaveURL(homeUrl);
  await expect(firstRow).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollY);
});

test('S10: an inactive member and an invoice account can read their history', async ({ activity: a }) => {
  const member = await a.arrange(email);
  const memberHistory = await a.history(member.id, '--mixed', '3', '--deactivate');
  await a.signIn(member);
  expect((await a.decodedToken())?.user?.active).toBe(false);
  await a.openActivity();
  await expect(a.rows()).toHaveCount(3);
  for (const [index, entry] of newestFirst(memberHistory.entries).entries()) await expectRow(a, index, entry);
  await a.signOut();

  const invoice = await a.arrange('invoice-account@example.test', 'INVOICE');
  const invoiceHistory = await a.history(invoice.id, '--mixed', '3');
  await a.signIn(invoice);
  await a.openActivity();
  await expect(a.rows()).toHaveCount(3);
  for (const [index, entry] of newestFirst(invoiceHistory.entries).entries()) await expectRow(a, index, entry);
});

test('S11: failed reads recover, and a deleted purchase says so', async ({ activity: a, page }) => {
  const user = await a.arrange(email);
  const { entries } = await a.history(user.id, '--mixed', '3');
  const [older, , newest] = entries;
  await a.signIn(user);

  await page.route('**/financial-mutations?*', (route) => route.abort());
  await a.openActivity();
  const failed = a.errorAlert().filter({ hasText: 'Activity could not be loaded' });
  await expect(failed).toBeVisible();
  await expect(a.rows()).toHaveCount(0);
  await page.unroute('**/financial-mutations?*');
  await failed.getByRole('button', { name: 'Try again' }).click();
  await expect(a.rows()).toHaveCount(3);

  await page.route('**/transactions/*', (route) => route.abort());
  await a.row('purchase', newest!.cents).getByRole('button').click();
  await expect(a.detailHeading('Could not load this entry')).toBeVisible();
  await expect(a.dialog().getByRole('link', { name: reportLabel })).toHaveCount(0);
  await expect(a.rows(true)).toHaveCount(3);
  await expect(a.rows(true).first()).toBeVisible();
  await page.unroute('**/transactions/*');
  await a.dialog().getByRole('button', { name: 'Retry' }).click();
  await expect(a.dialog().getByTestId('purchase-total')).toHaveText(plain(newest!.cents));
  await a.closeDialog();

  await a.deletePurchase(older!.key);
  await a.row('purchase', older!.cents).getByRole('button').click();
  await expect(a.notFound()).toBeVisible();
  await expect(a.dialog().getByRole('link', { name: reportLabel })).toHaveCount(0);
  await expect(a.dialog().getByTestId('purchase-total')).toHaveCount(0);
  await expect(a.rows(true)).toHaveCount(3);
});

test('S12: the history card shows placeholders while it loads and does not move when the rows arrive', async ({ activity: a, page }) => {
  const user = await a.arrange(email);
  await a.history(user.id, '--mixed', '3');
  await a.signIn(user);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/financial-mutations?*', async (route) => {
    await released;
    await route.continue();
  });
  await a.openActivity();

  await expect(a.tab.getByRole('status').filter({ hasText: 'Loading activity' })).toBeVisible();
  await expect(a.card().getByRole('heading', { name: 'Activity', level: 1 })).toBeVisible();
  await expect(a.period()).toBeVisible();
  await expect(a.rows()).toHaveCount(0);
  const placeholder = await a.card().boundingBox();
  const title = await a.card().getByRole('heading', { level: 1 }).boundingBox();
  await a.proof('activity-loading');

  release();
  await expect(a.rows()).toHaveCount(3);
  await expect(a.tab.getByRole('status').filter({ hasText: 'Loading activity' })).toHaveCount(0);
  const loaded = await a.card().boundingBox();
  expect(loaded!.x).toBeCloseTo(placeholder!.x);
  expect(loaded!.y).toBeCloseTo(placeholder!.y);
  expect(loaded!.width).toBeCloseTo(placeholder!.width);
  expect((await a.card().getByRole('heading', { level: 1 }).boundingBox())!.y).toBeCloseTo(title!.y);
});
