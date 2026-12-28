import type { PosSale } from '@sudosos/api';
import { createSudososI18n, type SupportedLocale } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { container, pointOfSale, product } from './checkout.fixtures';
import { CardGuard } from './components/CardGuard';
import { ProductGrid } from './components/ProductGrid';
import { OrderRail, type OrderRailProps } from './components/OrderRail';
import { SalesHistory } from './components/SalesHistory';
import { categoriesOf, visibleProducts } from './hooks/products.pure';
import { dockOf } from './hooks/quick-buy.pure';
import { IDLE_CARD_PAYMENT } from './hooks/terminal-payment.pure';
import type { Checkout, SalesPanel } from './hooks/useCheckout';
import en from './locales/en.json';
import nl from './locales/nl.json';
import { CheckoutView, type CheckoutViewProps } from './views/CheckoutView';

const texts = { en, nl };
const i18nOf = (language: SupportedLocale) => {
  const i18n = createSudososI18n({ en: { checkout: en }, nl: { checkout: nl } });
  void i18n.changeLanguage(language);
  return i18n;
};
const languages = { en: i18nOf('en'), nl: i18nOf('nl') };

const noop = fn();
const beer = { id: 2, name: 'Beer' };
const snacks = { id: 3, name: 'Snacks' };
const softDrinks = { id: 1, name: 'Soft Drinks' };


const till = pointOfSale([
  container(1, 900, [
    product(10, 'Cola', 110, { category: softDrinks }),
    product(11, 'Cola Zero', 110, { category: softDrinks }),
    product(12, 'Apple Juice', 155, { category: softDrinks }),
    product(13, 'Blond', 225, { category: beer }),
    product(14, 'Grolsch', 70, { category: beer, featured: true, preferred: true }),
    product(15, 'IPA', 265, { category: beer }),
    product(16, 'Bitterballen (6)', 425, { category: snacks, featured: true }),
    product(17, 'Cheese Toastie with Ham and Pineapple', 250, { category: snacks }),
    ...Array.from({ length: 16 }, (_, index) =>
      product(30 + index, `Special ${index + 1}`, 100 + 5 * index, { category: beer }),
    ),
  ]),
]);

const now = new Date().setHours(21, 43, 0, 0);
const yesterday = new Date(new Date(now).setHours(23, 10) - 86_400_000);
const alice = { id: 40, name: 'Alice Jansen', firstName: 'Alice', lastName: 'Jansen' };

function sale(id: number, overrides: Partial<PosSale> = {}): PosSale {
  return {
    id,
    version: 1,
    createdAt: new Date(now - (100 - id) * 60_000).toISOString(),
    buyer: { id: 20, name: 'Elias de Wit' },
    cashier: alice,
    totalCents: 330,
    products: [{ name: 'Cola Zero', amount: 3 }],
    ...overrides,
  };
}

const sales = [
  sale(99),
  sale(98, {
    buyer: { id: 21, name: 'Mila Visser' },
    totalCents: 1335,
    products: [
      { name: 'Cola Zero', amount: 3 },
      { name: 'Bitterballen (6)', amount: 2 },
      { name: 'Apple Juice', amount: 1 },
    ],
  }),
  sale(97, { buyer: { id: till.user.id, name: 'Borrel' }, totalCents: 225, products: [{ name: 'Blond', amount: 1 }] }),
  sale(96, { createdAt: yesterday.toISOString() }),
];

const tillSales: SalesPanel = { shows: 'till-sales', sales, failed: false, live: true, updatedAt: now };
const line = (id: number, count: number) => {
  const found = till.containers[0]!.products.find((each) => each.id === id)!;
  return {
    containerId: 1,
    containerRevision: 1,
    sellerId: 900,
    productId: id,
    productRevision: 1,
    name: found.name,
    unitPriceInclVatCents: found.priceInclVat.amount,
    count,
  };
};
const order = { pointOfSale: till, lines: [line(11, 3), line(16, 2), line(12, 1), line(17, 1)] };
const elias = { id: 20, name: 'Elias de Wit', locked: false, balanceCents: 2000, failed: false };
const longName = 'Wilhelmina Alexandra van der Boschkamper';

const dockWith = (productIds: (number | null)[], personal = true) =>
  dockOf(till, {
    quickBuy: {
      personal,
      spots: productIds.flatMap((productId, spot) =>
        productId === null ? [] : [{ spot, containerId: 1, productId }],
      ),
    },
    failed: false,
  });
const usuals = dockWith([14, 11, 16, 17, 10, 15]);

function checkoutOf(overrides: Partial<Checkout> = {}): Checkout {
  const all = { categoryId: null, search: '' };
  return {
    pointOfSale: till,
    order: { pointOfSale: null, lines: [] },
    buyer: null,
    lockedBuyerName: null,
    isChargingOther: false,
    sale: { at: 'ordering' },
    cardPayment: {
      state: IDLE_CARD_PAYMENT,
      readers: [],
      isLoadingReaders: false,
      refetchReaders: noop,
      canPayByCard: false,
      isActive: false,
      closedByAnswerAt: null,
      begin: noop,
      pickReader: noop,
      pickCashier: noop,
      retry: noop,
      cancel: noop,
      close: noop,
    },
    panel: tillSales,
    tiles: visibleProducts(till, all),
    dock: overrides.pointOfSale?.useAuthentication ? usuals : null,
    categories: categoriesOf(till),
    filter: all,
    setFilter: noop,
    left: null,
    missingCents: 0,
    tooExpensive: null,
    isSaleRunning: false,
    mayChangeOrder: true,
    cashierId: null,
    cashierName: null,
    newBalanceCents: null,
    removed: null,
    stopped: null,
    paidByCard: null,
    idleMsLeft: () => 24_000,
    add: () => true,
    remove: noop,
    pickBuyer: noop,
    lockBuyer: noop,
    checkout: noop,
    stop: noop,
    close: noop,
    chargeAs: noop,
    stopChecking: noop,
    ...overrides,
  };
}

function screen(
  overrides: Partial<Checkout> = {},
  language: SupportedLocale = 'en',
  viewProps: Partial<Pick<CheckoutViewProps, 'onPickBuyer' | 'onCheckout'>> = {},
) {
  return (
    <I18nextProvider i18n={languages[language]}>
      <CheckoutView
        checkout={checkoutOf(overrides)}
        leave={noop}
        openLinkCard={noop}
        openSettings={noop}
        {...viewProps}
      />
    </I18nextProvider>
  );
}

function rail(props: Partial<OrderRailProps>, language: SupportedLocale = 'en') {
  return (
    <I18nextProvider i18n={languages[language]}>
      <div className="relative ml-auto h-dvh w-[392px] bg-card">
        <OrderRail checkout={checkoutOf()} {...props} />
      </div>
    </I18nextProvider>
  );
}

const withOrder = { order, panel: { shows: 'order' } } satisfies Partial<Checkout>;

const meta: Meta = {
  title: 'POS/Checkout',
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'till' } },
};

export default meta;
type Story = StoryObj;

export const StaffedTillSales: Story = { render: () => screen() };

export const StaffedTillSalesDark: Story = { ...StaffedTillSales, globals: { mode: 'dark' } };

export const StaffedOrder: Story = {
  render: () => screen({ ...withOrder, buyer: elias }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [first, second] = canvas.getAllByTestId('order-line');
    const middle = (element: Element) => {
      const { y, height } = element.getBoundingClientRect();
      return y + height / 2;
    };
    expect(Math.round(middle(second!) - middle(first!))).toBe(68);
    const [minus] = canvas.getAllByRole('button', { name: /^Remove one/ });
    const [plus] = canvas.getAllByRole('button', { name: /^Add one/ });
    const minusBox = minus!.getBoundingClientRect();
    const plusBox = plus!.getBoundingClientRect();
    expect([Math.round(minusBox.width), Math.round(minusBox.height)]).toEqual([34, 34]);
    expect([Math.round(plusBox.width), Math.round(plusBox.height)]).toEqual([34, 34]);
    expect(plusBox.x).toBeGreaterThan(minusBox.right);
    expect(Math.abs(middle(minus!) - middle(first!))).toBeLessThanOrEqual(1);
    expect(Math.abs(middle(plus!) - middle(first!))).toBeLessThanOrEqual(1);
    const railBox = canvasElement.querySelector('aside')!.getBoundingClientRect();
    const totalBox = canvas.getByTestId('order-total').getBoundingClientRect();
    await expect(canvas.getByTestId('order-total')).toBeVisible();
    expect(totalBox.x).toBeGreaterThanOrEqual(railBox.x);
    expect(totalBox.right).toBeLessThanOrEqual(railBox.right);
    expect(totalBox.bottom).toBeLessThanOrEqual(window.innerHeight);
  },
};

export const StaffedOrderOnTablet: Story = {
  render: () => screen({ ...withOrder, buyer: elias }),
  globals: { viewport: { value: 'tillTablet' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('order-total')).toBeVisible();
    expect(canvas.getByTestId('order-total').getBoundingClientRect().bottom).toBeLessThanOrEqual(800);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    const grid = canvas.getByTestId('product-grid');
    expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth);
  },
};

export const MemberPurchases: Story = {
  render: () =>
    screen(
      {
        pointOfSale: { ...till, name: 'Bar', useAuthentication: true },
        buyer: { ...elias, balanceCents: -125 },
        panel: { ...tillSales, shows: 'buyer-sales', sales: sales.slice(0, 1) },
      },
      'en',
      { onPickBuyer: noop, onCheckout: noop },
    ),
};

export const SelfServiceChargingOther: Story = {
  render: () =>
    screen(
      {
        ...withOrder,
        pointOfSale: { ...till, name: 'Bar', useAuthentication: true },
        buyer: { ...elias, balanceCents: undefined },
        isChargingOther: true,
      },
      'en',
      { onPickBuyer: noop, onCheckout: noop },
    ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const buyerButton = canvas.getByTestId('buyer');
    await expect(buyerButton).toHaveTextContent('Elias de Wit');
    await expect(buyerButton).toHaveTextContent('Change');
    expect(canvas.queryByRole('button', { name: 'Link card' })).toBeNull();
    const orderTotal = canvas.getByTestId('order-total');
    expect(orderTotal).not.toHaveTextContent('Balance');
    expect(orderTotal).not.toHaveTextContent('After purchase');
  },
};

const bar = { ...till, name: 'Bar', useAuthentication: true };

function dockStory(
  dock: Checkout['dock'],
  overrides: Partial<Checkout> = {},
  language: SupportedLocale = 'en',
): Story {
  return {
    render: () =>
      screen(
        {
          pointOfSale: bar,
          buyer: elias,
          panel: { ...tillSales, shows: 'buyer-sales', sales: sales.slice(0, 1) },
          dock,
          ...overrides,
        },
        language,
        { onPickBuyer: noop, onCheckout: noop },
      ),
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const spots = canvas.getAllByTestId('quick-buy-spot');
      expect(spots).toHaveLength(6);
      const isTablet = window.innerHeight < 900;
      for (const spot of spots) {
        expect(Math.round(spot.getBoundingClientRect().height)).toBe(isTablet ? 84 : 80);
      }
      const box = canvas.getByTestId('quick-buy-dock').getBoundingClientRect();
      const cardBox = canvasElement.querySelector('main')!.getBoundingClientRect();
      expect(Math.abs(cardBox.bottom - box.bottom)).toBeLessThanOrEqual(1);
      expect(canvas.getByTestId('product-grid').getBoundingClientRect().bottom).toBeLessThan(box.y);
      if (!isTablet) {
        const total = canvas.getByTestId('order-total').getBoundingClientRect();
        expect(Math.abs(total.bottom - box.y)).toBeLessThanOrEqual(1);
      }
    },
  };
}

export const QuickBuy: Story = dockStory(usuals);
export const QuickBuyDark: Story = { ...QuickBuy, globals: { mode: 'dark' } };
export const QuickBuyInDutch: Story = dockStory(usuals, {}, 'nl');
export const QuickBuyOnTablet: Story = {
  ...QuickBuy,
  globals: { viewport: { value: 'tillTablet' } },
};
export const QuickBuyInOrder: Story = dockStory(usuals, withOrder);
export const QuickBuyPartlyEmpty: Story = dockStory(dockWith([14, null, 16], false));
export const QuickBuyLoading: Story = dockStory(
  dockOf(till, { quickBuy: undefined, failed: false }),
);
export const QuickBuyFailed: Story = dockStory(dockOf(till, { quickBuy: undefined, failed: true }));
export const QuickBuyTooExpensive: Story = dockStory(usuals, {
  left: 260,
  tooExpensive: { tap: 1, product: 'Bitterballen (6)', priceCents: 425, leftCents: 260 },
});

function aboutToLock(language: SupportedLocale, name: string, description: string): Story {
  return {
    render: () =>
      screen(
        {
          ...withOrder,
          pointOfSale: { ...till, name: 'Bar', useAuthentication: true },
          buyer: elias,
          idleMsLeft: () => 7_000,
        },
        language,
        { onPickBuyer: noop, onCheckout: noop },
      ),
    play: async ({ canvasElement }) => {
      const signOut = within(canvasElement).getByRole('button', { name });
      await expect(signOut).toHaveAccessibleDescription(description);
      expect(within(signOut).getByTestId('idle-seconds')).toBeVisible();
      const { width, height } = signOut.getBoundingClientRect();
      expect([Math.round(width), Math.round(height)]).toEqual([72, 68]);
    },
  };
}

export const SelfServiceAboutToLock = aboutToLock('en', 'Sign out', 'Signs you out in 7 seconds');
export const SelfServiceAboutToLockInDutch = aboutToLock(
  'nl',
  'Uitloggen',
  'Je wordt over 7 seconden uitgelogd',
);

export const SelfServiceOnTablet: Story = {
  render: () =>
    screen({
      pointOfSale: { ...till, name: 'Bar', useAuthentication: true },
      buyer: elias,
      panel: { ...tillSales, shows: 'buyer-sales', sales: sales.slice(0, 1) },
    }),
  globals: { viewport: { value: 'tillTablet' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect([window.innerWidth, window.innerHeight]).toEqual([1333, 800]);
    for (const name of ['Settings', 'Link card', 'Sign out']) {
      const control = canvas.getByRole('button', { name });
      await expect(control).toBeVisible();
      const { x, y, right, bottom, width, height } = control.getBoundingClientRect();
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(1333);
      expect(bottom).toBeLessThanOrEqual(800);
      expect(control.contains(document.elementFromPoint(x + width / 2, y + height / 2))).toBe(true);
    }
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

export const NotLive: Story = {
  render: () => screen({ panel: { ...tillSales, live: false } }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Not live since 21:43')).toBeVisible();
  },
};

export const NotLiveInDutch: Story = {
  render: () => screen({ panel: { ...tillSales, live: false } }, 'nl'),
};

function notLiveSinceYesterday(language: SupportedLocale, shows: SalesPanel['shows']): Story {
  return {
    render: () =>
      screen({ panel: { ...tillSales, shows, live: false, updatedAt: yesterday.getTime() } }, language),
    play: async ({ canvasElement }) => {
      const notice = within(canvasElement).getByText(/^(Not|Niet) live.* 23:10$/);
      const heading = within(canvasElement).getByRole('heading', { level: 2 });
      const lineHeight = Number.parseFloat(getComputedStyle(notice).lineHeight);
      await expect(notice.getBoundingClientRect().height).toBeLessThanOrEqual(lineHeight);
      expect(heading.getBoundingClientRect().height).toBeLessThanOrEqual(lineHeight);
      expect(notice.scrollWidth).toBeLessThanOrEqual(notice.clientWidth);
    },
  };
}

export const NotLiveSinceYesterday = notLiveSinceYesterday('en', 'buyer-sales');
export const NotLiveSinceYesterdayInDutch = notLiveSinceYesterday('nl', 'buyer-sales');

export const SalesFailed: Story = {
  render: () => screen({ panel: { ...tillSales, sales: undefined, failed: true, live: false } }),
};

export const NoSalesYet: Story = { render: () => screen({ panel: { ...tillSales, sales: [] } }) };

export const TooExpensive: Story = {
  render: () =>
    screen({
      ...withOrder,
      buyer: { ...elias, balanceCents: 1625 },
      left: 40,
      tooExpensive: { tap: 1, product: 'Cola', priceCents: 110, leftCents: 40 },
    }),
};

function message(overrides: Partial<Checkout>, language?: SupportedLocale): Story {
  return {
    render: () => screen(overrides, language),
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const shown = canvas.getByText(/3[.,]30/, { selector: '[role="status"] p' });
      const { x, right } = shown.getBoundingClientRect();
      const grid = canvas.getByTestId('product-grid').getBoundingClientRect();
      await expect(x).toBeGreaterThanOrEqual(grid.x);
      expect(right).toBeLessThanOrEqual(grid.right);
    },
  };
}
export const SaleRecorded = message({ sale: { at: 'recorded', sale: sales[0]! } });
export const PaidByCard = message({ paidByCard: { paymentId: 55, totalCents: 330 } });
export const PaidByCardInDutch = message({ paidByCard: { paymentId: 55, totalCents: 330 } }, 'nl');
export const CheckStopped = message({ stopped: { buyer: longName, totalCents: 330 } });
export const CheckStoppedInDutch = message({ stopped: { buyer: longName, totalCents: 330 } }, 'nl');

function SaleRecordedTransitionDemo() {
  const [recorded, setRecorded] = useState(false);
  return (
    <div className="relative">
      <div className="absolute top-3 left-3 z-30">
        <button
          className="rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-semibold shadow-xs"
          onClick={() => setRecorded((shown) => !shown)}
          type="button"
        >
          {recorded ? 'Hide transaction complete' : 'Show transaction complete'}
        </button>
      </div>
      {screen({ sale: recorded ? { at: 'recorded', sale: sales[0]! } : { at: 'ordering' } })}
    </div>
  );
}

export const SaleRecordedTransition: Story = {
  render: () => <SaleRecordedTransitionDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText(/Transaction complete/)).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Show transaction complete' }));
    await waitFor(() => expect(canvas.getByText(/Transaction complete/)).toBeVisible());
    await userEvent.click(canvas.getByRole('button', { name: 'Hide transaction complete' }));
    await waitFor(() => expect(canvas.queryByText(/Transaction complete/)).toBeNull());
  },
};

function missingBalance(language: SupportedLocale): Story {
  return {
    render: () =>
      rail(
        {
          checkout: checkoutOf({
            ...withOrder,
            buyer: { ...elias, balanceCents: 1005 },
            left: -12_180,
            missingCents: 12_180,
          }),
          onCheckout: noop,
          onLockBuyer: noop,
          onPickBuyer: noop,
        },
        language,
      ),
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const message = canvas.getByText(/121[.,]80/);
      await expect(message.scrollWidth).toBeLessThanOrEqual(message.clientWidth);
      const totalBox = canvas.getByTestId('order-total').getBoundingClientRect();
      const checkoutButton = canvas.getByRole('button', { name: texts[language].checkout });
      expect(totalBox.bottom).toBeLessThan(checkoutButton.getBoundingClientRect().top);
      expect(checkoutButton).toBeDisabled();
    },
  };
}

export const BuyerWithoutEnoughBalance = missingBalance('en');
export const BuyerWithoutEnoughBalanceInDutch = missingBalance('nl');

export const BalanceLoading: Story = {
  render: () => screen({ ...withOrder, buyer: { ...elias, balanceCents: undefined } }),
};

export const SearchWithoutResults: Story = {
  render: () => screen({ tiles: [], filter: { categoryId: null, search: 'xyz' } }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('No products match your search.')).toBeVisible();
  },
};

const pressed = fn();
const enterStopped = fn<(stopped: boolean) => void>();
const searches = fn<(search: string) => void>();

function SearchingTill() {
  const [filter, setFilter] = useState<Checkout['filter']>({ categoryId: null, search: '' });
  searches(filter.search);
  return (
    <div
      onClick={pressed}
      onKeyDown={(event) => {
        if (event.key === 'Enter') enterStopped(event.defaultPrevented);
      }}
      role="presentation"
    >
      <CardGuard />
      {screen({ filter, setFilter, tiles: visibleProducts(till, filter) })}
    </div>
  );
}

function cardWhileSearching(before: string, tiles: number): Story {
  return {
    render: () => <SearchingTill />,
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const field = canvas.getByRole('textbox', { name: 'Product name' });
      await userEvent.click(field);
      if (before) await userEvent.keyboard(before);
      pressed.mockClear();
      await userEvent.keyboard('nfc04a1b2c3{Enter}');
      await expect(field).toHaveValue(before);
      expect(searches).toHaveBeenLastCalledWith(before);
      expect(canvasElement.querySelectorAll('[data-product]')).toHaveLength(tiles);
      expect(field).toHaveFocus();
      expect(enterStopped).toHaveBeenLastCalledWith(true);
      expect(pressed).not.toHaveBeenCalled();
    },
  };
}

export const CardWithAnEmptySearch = cardWhileSearching('', 24);
export const CardAfterSomeSearchText = cardWhileSearching('col', 2);
export const CardAfterSearchTextWithAnN = cardWhileSearching('no', 0);

export const TypingNfcByHand: Story = {
  render: () => <SearchingTill />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole('textbox', { name: 'Product name' });
    await userEvent.click(field);
    pressed.mockClear();
    await userEvent.keyboard('nfc');
    await expect(field).toHaveValue('nfc');
    await userEvent.keyboard('{Enter}');
    await expect(field).toHaveValue('nfc');
    expect(enterStopped).toHaveBeenLastCalledWith(false);
    expect(pressed).not.toHaveBeenCalled();
  },
};

function grid(props: Partial<React.ComponentProps<typeof ProductGrid>>) {
  return (
    <I18nextProvider i18n={languages.en}>
      <main className="relative flex h-dvh flex-col bg-card p-6">
        <ProductGrid isSearching={false} left={null} onAdd={noop} tiles={undefined} {...props} />
      </main>
    </I18nextProvider>
  );
}

export const ProductsLoading: Story = { render: () => grid({}) };

export const ProductsFailed: Story = { render: () => grid({ failed: true }) };

function LoadingSwap() {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      {grid({ tiles: loaded ? checkoutOf().tiles : undefined })}
      <I18nextProvider i18n={languages.en}>
        <aside className="fixed top-[133px] right-[47px] flex h-96 w-[350px] flex-col" data-testid="panel">
          <SalesHistory {...tillSales} guestId={901} sales={loaded ? sales : undefined} />
        </aside>
      </I18nextProvider>
      <button className="fixed top-0 left-0" onClick={() => setLoaded(true)} type="button">
        Finish loading
      </button>
    </>
  );
}

export const LoadingAndLoadedKeepTheSameSize: Story = {
  render: () => <LoadingSwap />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const boxOf = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    const area = canvas.getByTestId('product-grid');
    const firstTile = () => area.querySelector('.grid > :not([role="status"])')!;
    const before = [boxOf(area), boxOf(firstTile()), boxOf(canvas.getAllByTestId('sale-skeleton')[0]!)];
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    const after = [boxOf(area), boxOf(firstTile()), boxOf(canvas.getAllByTestId('sale')[0]!.firstElementChild!)];
    await expect(after).toEqual(before);
  },
};

function BusyTill() {
  const [newest, setNewest] = useState(60);
  const busy = Array.from({ length: newest }, (_, index) => sale(newest - index));
  return (
    <>
      {screen({ panel: { ...tillSales, sales: busy } })}
      <button className="fixed top-0 left-0" onClick={() => setNewest(newest + 1)} type="button">
        Sell on the other till
      </button>
    </>
  );
}

export const NewSaleWhileScrolledDown: Story = {
  render: () => <BusyTill />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = canvas.getByTestId('sales');
    const sell = canvas.getByRole('button', { name: 'Sell on the other till' });
    list.scrollTop = 400;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const watched = canvas.getAllByTestId('sale')[10]!;
    const place = watched.getBoundingClientRect().y;
    await userEvent.click(sell);
    await expect(canvas.getByRole('button', { name: '1 new sale' })).toBeVisible();
    await waitFor(() => expect(Math.abs(watched.getBoundingClientRect().y - place)).toBeLessThan(1));
    await userEvent.click(sell);
    await userEvent.click(canvas.getByRole('button', { name: '2 new sales' }));
    await waitFor(() => expect(list.scrollTop).toBe(0));
    await waitFor(() => expect(canvas.queryByRole('button', { name: /new sale/ })).toBeNull());
  },
};

function headerStory(language: SupportedLocale, buyer: Checkout['buyer'], onLockBuyer?: () => void): Story {
  return {
    render: () =>
      rail(
        { checkout: checkoutOf({ ...withOrder, buyer }), onCheckout: noop, onLockBuyer, onPickBuyer: noop },
        language,
      ),
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const { checkout, chargeSomeone, order: orderTexts } = texts[language];
      const railBox = canvasElement.querySelector('aside')!.getBoundingClientRect();
      const buyerButton = canvas.getByTestId('buyer');
      const buyerBox = buyerButton.getBoundingClientRect();
      expect(Math.round(buyerBox.height)).toBe(50);
      expect(buyerBox.x).toBeGreaterThanOrEqual(railBox.x);
      expect(buyerBox.right).toBeLessThanOrEqual(railBox.right);
      const checkoutButton = canvas.getByRole('button', {
        name: buyer ? checkout : chargeSomeone,
      });
      const checkoutBox = checkoutButton.getBoundingClientRect();
      expect(Math.round(checkoutBox.height)).toBe(68);
      expect(checkoutBox.right).toBeLessThanOrEqual(railBox.right);
      const firstLine = canvas.getAllByTestId('order-line')[0]!.getBoundingClientRect();
      expect(firstLine.top).toBeGreaterThanOrEqual(buyerBox.bottom);
      if (buyer && onLockBuyer) {
        const lockBox = canvas
          .getByRole('button', { name: orderTexts.lock })
          .getBoundingClientRect();
        expect([Math.round(lockBox.width), Math.round(lockBox.height)]).toEqual([50, 50]);
        expect(lockBox.right).toBeLessThan(buyerBox.x);
        expect(canvas.queryByText(orderTexts.for)).toBeNull();
        const marks = within(buyerButton).queryAllByLabelText(texts[language].buyers.under18);
        expect(marks).toHaveLength(buyer.ofAge === false ? 1 : 0);
        expect(canvas.queryAllByLabelText(texts[language].buyers.under18)).toHaveLength(
          marks.length,
        );
      } else {
        const label = canvas.getByText(orderTexts.for);
        expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
        expect(label.getBoundingClientRect().height).toBeLessThanOrEqual(50);
        expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(buyerBox.x);
      }
    },
  };
}

const longBuyer = { ...elias, name: longName };

export const HeaderWithoutBuyer: Story = headerStory('en', null, noop);
export const HeaderWithoutBuyerInDutch: Story = headerStory('nl', null, noop);
export const HeaderWithLock: Story = headerStory('en', { ...elias, locked: true }, noop);
export const HeaderWithLockAndLongName: Story = headerStory('en', longBuyer, noop);
export const HeaderWithLockAndLongNameInDutch: Story = headerStory('nl', longBuyer, noop);
export const HeaderWithLongName: Story = headerStory('en', longBuyer);
export const HeaderWithLongNameInDutch: Story = headerStory('nl', longBuyer);
export const HeaderUnder18: Story = headerStory('en', { ...elias, ofAge: false }, noop);
export const HeaderUnder18WithLongName: Story = headerStory('nl', { ...longBuyer, ofAge: false }, noop);

export const StaffedOverridingLockedBuyer: Story = {
  render: () =>
    screen({
      ...withOrder,
      buyer: elias,
      lockedBuyerName: 'Company X Borrel',
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const lockButton = canvas.getByRole('button', {
      name: 'Return to locked buyer Company X Borrel',
    });
    const buyerButton = canvas.getByTestId('buyer');
    const lockBox = lockButton.getBoundingClientRect();
    const buyerBox = buyerButton.getBoundingClientRect();
    expect(lockButton).toHaveAttribute('aria-pressed', 'false');
    expect([Math.round(lockBox.width), Math.round(lockBox.height)]).toEqual([50, 50]);
    expect(Math.round(buyerBox.height)).toBe(50);
    expect(lockBox.right).toBeLessThan(buyerBox.x);
    await expect(within(buyerButton).getByText('Elias de Wit')).toBeVisible();
    await expect(within(buyerButton).getByText('Returns to Company X Borrel')).toBeVisible();
    const firstLine = canvas.getAllByTestId('order-line')[0]!.getBoundingClientRect();
    expect(firstLine.top).toBeGreaterThanOrEqual(buyerBox.bottom);
  },
};

export const StaffedBacTheme: Story = {
  render: () => (
    <div data-theme="grolsch-green">
      {screen({
        ...withOrder,
        buyer: { ...elias, locked: true },
      })}
    </div>
  ),
};

export const StaffedIvvTheme: Story = {
  render: () => (
    <div data-theme="ivv-navy">
      {screen({
        ...withOrder,
        buyer: { ...elias, locked: true },
      })}
    </div>
  ),
};
