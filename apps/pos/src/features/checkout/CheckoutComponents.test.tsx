// @vitest-environment happy-dom
import type { PosSale } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { container, pointOfSale, product } from './checkout.fixtures';
import { Coverable } from '../../layouts/covered';
import { focusWhileOpen } from './components/focus-while-open';
import { OrderHeader, type OrderHeaderProps } from './components/OrderHeader';
import { OrderRail, type OrderRailProps } from './components/OrderRail';
import { OrderTotal, type OrderTotalProps } from './components/OrderTotal';
import { ProductGrid, type ProductGridProps } from './components/ProductGrid';
import { ProductImage } from './components/ProductImage';
import { ProductSearch, type ProductSearchProps } from './components/ProductSearch';
import { SalesHistory, type SalesHistoryProps } from './components/SalesHistory';
import { TillMessage, type TillMessageProps } from './components/TillMessage';
import type { ProductFilter, Tile } from './hooks/products.pure';
import type { Checkout } from './hooks/useCheckout';
import en from './locales/en.json';
import nl from './locales/nl.json';
import { CheckoutView } from './views/CheckoutView';

const i18n = createSudososI18n({ en: { checkout: en }, nl: { checkout: nl } });
const NOW = new Date(2026, 11, 24, 21, 0);

let host: HTMLDivElement;
let root: Root;

function render(node: ReactNode) {
  act(() => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
}

function queryButton(name: string): HTMLButtonElement | undefined {
  return [...host.querySelectorAll('button')].find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
  );
}

function button(name: string): HTMLButtonElement {
  const found = queryButton(name);
  if (!found) throw new Error(`No button "${name}" in: ${host.textContent}`);
  return found;
}

const click = (target: HTMLElement) => act(() => target.click());

function sampleSale(id: number, overrides: Partial<PosSale> = {}): PosSale {
  return {
    id,
    version: 1,
    createdAt: NOW.toISOString(),
    buyer: { id: 20, name: 'Elias de Wit' },
    cashier: { id: 40, name: 'Alice Jansen', firstName: 'Alice', lastName: 'Jansen' },
    totalCents: 220,
    products: [{ name: 'Cola', amount: 2 }],
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('OrderHeader', () => {
  const show = (props: OrderHeaderProps) => render(<OrderHeader {...props} />);
  const buyerNode = () => host.querySelector<HTMLElement>('[data-testid="buyer"]')!;

  it('shows a highlighted full-width buyer button when charging someone else in self-service', () => {
    const onPickBuyer = vi.fn();
    show({
      buyer: { name: 'Elias de Wit', firstName: 'Elias', ofAge: true, locked: false },
      selfService: true,
      isChargingOther: true,
      onPickBuyer,
    });
    const picker = buyerNode() as HTMLButtonElement;
    expect(picker.tagName).toBe('BUTTON');
    expect(picker.textContent).toContain('Elias de Wit');
    expect(picker.textContent).toContain('Change');
    expect(picker.className).toContain('bg-primary/10');
    expect(queryButton('Link card')).toBeUndefined();
    click(picker);
    expect(onPickBuyer).toHaveBeenCalledTimes(1);

    show({
      buyer: null,
      selfService: true,
      isChargingOther: true,
      disabled: true,
      onPickBuyer,
    });
    expect(buyerNode().textContent).toContain('No one');
    expect((buyerNode() as HTMLButtonElement).disabled).toBe(true);
  });

  it('falls back from firstName to name to No one in self-service, with optional Link card and buyer button', () => {
    const onLinkCard = vi.fn();
    const onPickBuyer = vi.fn();
    show({
      buyer: { name: 'Mila Visser', firstName: 'Mila', locked: false },
      selfService: true,
      onLinkCard,
      onPickBuyer,
    });
    expect(buyerNode().tagName).toBe('BUTTON');
    expect(buyerNode().textContent).toBe('Mila');
    click(button('Link card'));
    click(buyerNode());
    expect(onLinkCard).toHaveBeenCalledTimes(1);
    expect(onPickBuyer).toHaveBeenCalledTimes(1);

    show({
      buyer: { name: 'Borrelcommissie', firstName: '', locked: false },
      selfService: true,
    });
    expect(queryButton('Link card')).toBeUndefined();
    expect(buyerNode().tagName).toBe('DIV');
    expect(buyerNode().textContent).toBe('Borrelcommissie');

    show({
      buyer: null,
      selfService: true,
    });
    expect(buyerNode().textContent).toBe('No one');
  });

  it('renders staffed buyer with lock toggle, under-18 mark, and disabled state', () => {
    const onLockBuyer = vi.fn();
    const onPickBuyer = vi.fn();
    show({
      buyer: { name: 'Robin Smit', ofAge: false, locked: false },
      onLockBuyer,
      onPickBuyer,
    });
    const lockButton = button('Keep this buyer after the sale');
    expect(lockButton.getAttribute('aria-pressed')).toBe('false');
    expect(buyerNode().textContent).toBe('Robin Smit-18');
    expect(host.querySelector('[aria-label="Under 18"]')).not.toBeNull();
    click(lockButton);
    expect(onLockBuyer).toHaveBeenCalledTimes(1);

    show({
      buyer: { name: 'Elias de Wit', ofAge: true, locked: true },
      disabled: true,
      onLockBuyer,
      onPickBuyer,
    });
    expect(button('Keep this buyer after the sale').getAttribute('aria-pressed')).toBe('true');
    expect(button('Keep this buyer after the sale').disabled).toBe(true);
    expect((buyerNode() as HTMLButtonElement).disabled).toBe(true);
    expect(host.querySelector('[aria-label="Under 18"]')).toBeNull();
  });

  it('shows the order-for label when staffed without lock control or without a buyer', () => {
    show({
      buyer: { name: 'Elias de Wit', ofAge: true, locked: false },
    });
    expect(host.textContent).toContain('Current order for');
    expect(queryButton('Keep this buyer after the sale')).toBeUndefined();
    expect((buyerNode() as HTMLButtonElement).disabled).toBe(true);

    show({
      buyer: null,
      disabled: true,
    });
    expect(host.textContent).toContain('Current order for');
    expect(buyerNode().textContent).toBe('No one');
    expect((buyerNode() as HTMLButtonElement).disabled).toBe(true);
  });

  it('renders a subtle dashed lock and two-line buyer button when overriding a locked fallback', () => {
    const onLockBuyer = vi.fn();
    const onPickBuyer = vi.fn();
    show({
      buyer: { name: 'Elias de Wit', ofAge: true, locked: false },
      lockedBuyerName: 'Company X',
      onLockBuyer,
      onPickBuyer,
    });
    const lockButton = button('Return to locked buyer Company X');
    expect(lockButton.getAttribute('aria-pressed')).toBe('false');
    expect(lockButton.className).toContain('border-dashed');
    expect(lockButton.querySelector('span.rounded-full')).not.toBeNull();
    expect(buyerNode().textContent).toBe('Elias de WitReturns to Company X');
    expect(host.querySelector('[aria-label="Under 18"]')).toBeNull();
    click(lockButton);
    expect(onLockBuyer).toHaveBeenCalledTimes(1);

    show({
      buyer: { name: 'Robin Smit', ofAge: false, locked: false },
      lockedBuyerName: 'Company X',
      onLockBuyer,
      onPickBuyer,
    });
    expect(buyerNode().textContent).toBe('Robin SmitReturns to Company X-18');
    expect(host.querySelector('[aria-label="Under 18"]')).not.toBeNull();

    show({
      buyer: null,
      lockedBuyerName: 'Company X',
      onLockBuyer,
      onPickBuyer,
    });
    const emptyLock = button('Return to locked buyer Company X');
    expect(emptyLock.getAttribute('aria-pressed')).toBe('false');
    expect(buyerNode().textContent).toBe('No oneReturns to Company X');
    click(emptyLock);
    expect(onLockBuyer).toHaveBeenCalledTimes(2);
  });
});

describe('ProductImage', () => {
  it('renders a product img when an image path is set, and an uppercase initial otherwise', () => {
    render(<ProductImage className="size-full" image="weizen.png" name="Weizen" />);
    const img = host.querySelector('img')!;
    expect(img).not.toBeNull();
    expect(img.getAttribute('src')).toBe('/static/products/weizen.png');
    expect(img.getAttribute('alt')).toBe('');

    render(<ProductImage className="size-full" image={null} name="  cola " />);
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toBe('C');
  });
});

describe('ProductGrid', () => {
  const onAdd = vi.fn();
  const baseTiles: Tile[] = [
    {
      containerId: 1,
      productId: 10,
      name: 'Weizen',
      priceCents: 200,
      image: 'weizen.png',
      featured: true,
    },
    {
      containerId: 1,
      productId: 11,
      name: 'Cola',
      priceCents: 110,
      image: null,
      featured: false,
    },
  ];
  const show = (props: Partial<ProductGridProps> = {}) =>
    render(
      <ProductGrid
        isSearching={false}
        left={null}
        onAdd={onAdd}
        tiles={baseTiles}
        {...props}
      />,
    );

  it('shows a failure message when loading products failed', () => {
    show({ tiles: undefined, failed: true });
    expect(host.textContent).toContain('Could not load the products');
  });

  it('shows loading skeletons while products are undefined', () => {
    show({ tiles: undefined, failed: false });
    expect(host.querySelector('[role="status"]')!.textContent).toBe('Loading products');
    expect(host.querySelectorAll('[data-product]')).toHaveLength(0);
    expect(host.querySelectorAll('.h-\\[184px\\]')).toHaveLength(20);
  });

  it('distinguishes an empty search from a till with no products', () => {
    show({ tiles: [], isSearching: true });
    expect(host.textContent).toContain('No products match your search.');

    show({ tiles: [], isSearching: false });
    expect(host.textContent).toContain('This till has no products.');
  });

  it('shows promo badge, product image, order quantity, and dimmed unaffordable tiles', () => {
    show({
      left: 150,
      orderQuantities: new Map([['1:11', 3]]),
    });
    const weizen = host.querySelector<HTMLButtonElement>('[data-product="Weizen"]')!;
    const cola = host.querySelector<HTMLButtonElement>('[data-product="Cola"]')!;

    expect(weizen.textContent).toContain('Promo');
    expect(weizen.querySelector('img')!.getAttribute('src')).toBe('/static/products/weizen.png');
    expect(weizen.getAttribute('aria-disabled')).toBe('true');

    expect(cola.textContent).not.toContain('Promo');
    expect(cola.querySelector('img')).toBeNull();
    expect(cola.getAttribute('aria-disabled')).toBe('false');
    expect(cola.textContent).toContain('3');

    click(cola);
    expect(onAdd).toHaveBeenCalledWith(baseTiles[1], cola);
  });
});

describe('ProductSearch', () => {
  const categories = [
    { id: 1, name: 'Drinks' },
    { id: 2, name: 'Snacks' },
  ];

  function show(
    filter: ProductFilter,
    onFilter: ProductSearchProps['onFilter'] = vi.fn(),
  ) {
    render(<ProductSearch categories={categories} filter={filter} onFilter={onFilter} />);
    return {
      input: host.querySelector<HTMLInputElement>('input[aria-label="Product name"]')!,
      box: host.querySelector<HTMLDivElement>('[role="presentation"]')!,
      close: button('Close search'),
      onFilter,
    };
  }

  it('expands on container click, blurs closed only when empty, and handles Escape and other keys', () => {
    const onFilter = vi.fn();
    const { input, box, close } = show({ categoryId: null, search: '' }, onFilter);

    expect(close.getAttribute('aria-hidden')).toBe('true');
    click(box);
    expect(document.activeElement).toBe(input);
    expect(close.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onFilter).not.toHaveBeenCalled();
    expect(close.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      input.blur();
    });
    expect(close.getAttribute('aria-hidden')).toBe('true');

    const withText = show({ categoryId: null, search: 'col' }, onFilter);
    act(() => {
      withText.input.focus();
      withText.input.blur();
    });
    expect(withText.close.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      withText.input.focus();
      withText.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onFilter).toHaveBeenCalledWith({ categoryId: null, search: '' });
  });

  it('prevents mousedown default on clear button and supports All and category pills', () => {
    const onFilter = vi.fn();
    const { close } = show({ categoryId: 2, search: '' }, onFilter);

    const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    act(() => {
      close.dispatchEvent(mouseDown);
    });
    expect(mouseDown.defaultPrevented).toBe(true);

    expect(button('Snacks').getAttribute('aria-pressed')).toBe('true');
    click(button('All'));
    expect(onFilter).toHaveBeenLastCalledWith({ categoryId: null, search: '' });

    click(button('Drinks'));
    expect(onFilter).toHaveBeenLastCalledWith({ categoryId: 1, search: '' });
  });
});

describe('SalesHistory', () => {
  const show = (props: Partial<SalesHistoryProps> = {}) =>
    render(
      <SalesHistory
        failed={false}
        guestId={901}
        live={true}
        sales={[sampleSale(1)]}
        shows="till-sales"
        updatedAt={NOW.getTime()}
        {...props}
      />,
    );

  it('shows loading skeletons while sales are undefined and not failed', () => {
    show({ sales: undefined, failed: false });
    const statuses = [...host.querySelectorAll('[role="status"]')].map((el) => el.textContent);
    expect(statuses).toContain('Loading sales');
    expect(host.querySelectorAll('[data-testid="sale-skeleton"]')).toHaveLength(6);
  });

  it('shows an empty message when there are no sales yet', () => {
    show({ sales: [] });
    expect(host.textContent).toContain('Nothing sold yet.');
  });

  it('handles sales without a cashier, guest card payments, and buyer-sales mode', () => {
    show({
      sales: [sampleSale(1, { buyer: { id: 901, name: 'Borrel' }, cashier: null })],
      shows: 'till-sales',
    });
    expect(host.textContent).toContain('Card payment');
    expect(host.textContent).not.toContain('by ');

    show({
      sales: [sampleSale(2, { buyer: { id: 20, name: 'Elias de Wit' } })],
      shows: 'buyer-sales',
    });
    expect(host.textContent).toContain('Recent purchases');
    expect(host.textContent).not.toContain('Elias de Wit');
  });

  it('shows a jump-to-top badge when scrolled down and new sales arrive, and clears it at the top', () => {
    const first = sampleSale(1);
    const second = sampleSale(2, { buyer: { id: 21, name: 'Mila Visser' } });
    const third = sampleSale(3, { buyer: { id: 22, name: 'Robin Smit' } });

    show({ sales: [first] });
    const list = host.querySelector<HTMLUListElement>('[data-testid="sales"]')!;
    const scrollTo = vi.fn();
    list.scrollTo = scrollTo;

    Object.defineProperty(list, 'scrollTop', { value: 120, configurable: true });
    act(() => {
      list.dispatchEvent(new Event('scroll'));
    });

    Object.defineProperty(list, 'scrollTop', { value: 200, configurable: true });
    act(() => {
      list.dispatchEvent(new Event('scroll'));
    });

    show({ sales: [third, second, first] });
    const jump = button('2 new sales');
    expect(host.querySelectorAll('[data-testid="sale"]')[0]!.className).toContain('transition');
    click(jump);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });

    Object.defineProperty(list, 'scrollTop', { value: 0, configurable: true });
    act(() => {
      list.dispatchEvent(new Event('scroll'));
    });
    expect(queryButton('2 new sales')).toBeUndefined();
  });
});

describe('OrderTotal', () => {
  const show = (props: OrderTotalProps) => render(<OrderTotal {...props} />);

  it('shows warning color for negative balance after purchase and normal color otherwise', () => {
    show({
      buyer: { balanceCents: 100, failed: false },
      totalCents: 250,
      missingCents: 0,
    });
    expect(host.textContent).toContain('After purchase');
    expect(host.textContent).toContain('-\u20ac1.50');
    const amounts = [...host.querySelectorAll('[data-testid="order-total"] span')];
    expect(amounts.some((el) => el.className.includes('text-warning'))).toBe(true);

    show({
      buyer: { balanceCents: 500, failed: false },
      totalCents: 0,
      missingCents: 0,
    });
    expect(host.textContent).toContain('Balance');
    expect(host.textContent).toContain('\u20ac5.00');
  });

  it('shows loading status while buyer balance is undefined, and hides balance without a buyer', () => {
    show({
      buyer: { balanceCents: undefined, failed: false },
      totalCents: 0,
      missingCents: 0,
    });
    expect(host.querySelector('[role="status"]')!.textContent).toBe('Loading balance');

    show({
      buyer: null,
      totalCents: 110,
      missingCents: 0,
    });
    expect(host.textContent).not.toContain('Balance');
    expect(host.textContent).not.toContain('After purchase');
  });
});

describe('OrderRail', () => {
  it('omits the checkout button when onCheckout is not provided', () => {
    const checkout: OrderRailProps['checkout'] = {
      pointOfSale: pointOfSale([container(1, 900, [product(10, 'Cola', 110)])]),
      order: { pointOfSale: null, lines: [] },
      buyer: null,
      lockedBuyerName: null,
      isChargingOther: false,
      sale: { at: 'ordering' },
      panel: {
        shows: 'till-sales',
        sales: [],
        failed: false,
        live: true,
        updatedAt: NOW.getTime(),
      },
      left: null,
      missingCents: 0,
      mayChangeOrder: true,
      isSaleRunning: false,
      idleMsLeft: () => null,
      add: vi.fn(),
      remove: vi.fn(),
    };
    render(<OrderRail checkout={checkout} />);
    expect(queryButton('Checkout')).toBeUndefined();
    expect(queryButton('Sign out')).toBeUndefined();
  });
});

describe('focusWhileOpen', () => {
  it('skips restoring focus when the previous active element was not an HTMLElement', () => {
    const target = document.createElement('button');
    document.body.append(target);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(svg);
    const restore = focusWhileOpen(target);
    expect(() => restore()).not.toThrow();
    vi.restoreAllMocks();
    target.remove();
  });
});

describe('CheckoutView', () => {
  const colaTile: Tile = {
    containerId: 1,
    productId: 10,
    name: 'Cola',
    priceCents: 110,
    image: null,
    featured: false,
  };

  function makeCheckout(overrides: Partial<Checkout> = {}): Checkout {
    const pos = pointOfSale([container(1, 900, [product(10, 'Cola', 110)])]);
    return {
      pointOfSale: pos,
      order: { pointOfSale: null, lines: [] },
      buyer: null,
      lockedBuyerName: null,
      isChargingOther: false,
      sale: { at: 'ordering' },
      panel: { shows: 'order' },
      live: undefined,
      tiles: [colaTile],
      categories: [],
      filter: { categoryId: null, search: '' },
      setFilter: vi.fn(),
      left: null,
      missingCents: 0,
      tooExpensive: null,
      isSaleRunning: false,
      mayChangeOrder: true,
      cashierId: null,
      cashierName: null,
      newBalanceCents: null,
      removed: [],
      stopped: null,
      paidByCard: null,
      add: vi.fn(() => true),
      remove: vi.fn(),
      pickBuyer: vi.fn(),
      lockBuyer: vi.fn(),
      checkout: vi.fn(),
      chargeAs: vi.fn(),
      stop: vi.fn(),
      close: vi.fn(),
      stopChecking: vi.fn(),
      idleMsLeft: () => null,
      cardPayment: {
        state: { at: 'idle' },
        readers: [],
        isLoadingReaders: false,
        refetchReaders: vi.fn(),
        canPayByCard: false,
        isActive: false,
        closedByAnswerAt: null,
        begin: vi.fn(),
        pickReader: vi.fn(),
        pickCashier: vi.fn(),
        retry: vi.fn(),
        cancel: vi.fn(),
        close: vi.fn(),
      },
      ...overrides,
    } as unknown as Checkout;
  }

  it('defaults live indicator to green when panel shows order with undefined live, and warning when not live', () => {
    render(
      <Coverable covered={false}>
        <CheckoutView
          checkout={makeCheckout({ live: undefined, panel: { shows: 'order' } })}
          leave={vi.fn()}
          openLinkCard={vi.fn()}
          openSettings={vi.fn()}
        />
      </Coverable>,
    );
    expect(button('Settings').querySelector('.bg-success')).not.toBeNull();

    render(
      <Coverable covered={false}>
        <CheckoutView
          checkout={makeCheckout({ live: false, panel: { shows: 'order' } })}
          leave={vi.fn()}
          openLinkCard={vi.fn()}
          openSettings={vi.fn()}
        />
      </Coverable>,
    );
    expect(button('Settings').querySelector('.bg-warning')).not.toBeNull();
  });

  it('falls back to order-panel target when flying an added self-service product not yet in DOM', () => {
    const pos = {
      ...pointOfSale([container(1, 900, [product(10, 'Cola', 110)])]),
      useAuthentication: true,
    };
    const checkout = makeCheckout({ pointOfSale: pos });
    render(
      <Coverable covered={false}>
        <CheckoutView
          checkout={checkout}
          leave={vi.fn()}
          openLinkCard={vi.fn()}
          openSettings={vi.fn()}
        />
      </Coverable>,
    );
    const tileButton = host.querySelector<HTMLButtonElement>('[data-product="Cola"]')!;
    click(tileButton);
    expect(checkout.add).toHaveBeenCalledWith(colaTile);
  });
});

describe('TillMessage', () => {
  const pos = pointOfSale([container(1, 900, [product(10, 'Cola', 110)])]);
  const baseProps = (overrides: Partial<TillMessageProps> = {}): TillMessageProps => ({
    pointOfSale: pos,
    tooExpensive: null,
    sale: { at: 'ordering' },
    stopped: null,
    paidByCard: null,
    ...overrides,
  });
  const pill = () => host.querySelector<HTMLParagraphElement>('[role="status"] p');

  it('transitions in from the bottom after an empty mount and unmounts when its exit transition finishes', () => {
    render(<TillMessage {...baseProps()} />);
    expect(pill()).toBeNull();

    render(<TillMessage {...baseProps({ sale: { at: 'recorded', sale: sampleSale(1) } })} />);
    const entered = pill()!;
    expect(entered.textContent).toBe('Transaction complete: Elias de Wit, €2.20');
    expect(entered.getAttribute('data-state')).toBe('open');
    expect(entered.getAttribute('aria-hidden')).toBeNull();
    expect(entered.className).toContain('starting:opacity-0');
    expect(entered.className).toContain('motion-safe:starting:translate-y-2');
    expect(entered.className).toContain('ease-spring');

    render(<TillMessage {...baseProps()} />);
    const closing = pill()!;
    expect(closing.textContent).toBe('Transaction complete: Elias de Wit, €2.20');
    expect(closing.getAttribute('data-state')).toBe('closed');
    expect(closing.getAttribute('aria-hidden')).toBe('true');
    expect(closing.className).toContain('opacity-0');
    expect(closing.className).toContain('motion-safe:translate-y-2');
    expect(closing.className).toContain('ease-exit');

    act(() => {
      closing.dispatchEvent(new Event('transitionend', { bubbles: true }));
    });
    expect(pill()).toBeNull();
  });

  it('appears without entry motion when already showing on first render', () => {
    render(<TillMessage {...baseProps({ sale: { at: 'recorded', sale: sampleSale(2) } })} />);
    const mounted = pill()!;
    expect(mounted.getAttribute('data-state')).toBe('open');
    expect(mounted.className).not.toContain('starting:opacity-0');

    render(<TillMessage {...baseProps()} />);
    act(() => {
      pill()!.dispatchEvent(new Event('transitioncancel', { bubbles: true }));
    });
    expect(pill()).toBeNull();

    render(<TillMessage {...baseProps({ sale: { at: 'recorded', sale: sampleSale(3) } })} />);
    expect(pill()!.className).toContain('starting:opacity-0');
  });

  it('reverses smoothly back to open if another message arrives before the exit finishes', () => {
    render(<TillMessage {...baseProps()} />);
    render(<TillMessage {...baseProps({ sale: { at: 'recorded', sale: sampleSale(4) } })} />);
    render(<TillMessage {...baseProps()} />);
    expect(pill()!.getAttribute('data-state')).toBe('closed');

    render(<TillMessage {...baseProps({ paidByCard: { paymentId: 12, totalCents: 330 } })} />);
    const reopened = pill()!;
    expect(reopened.textContent).toBe('Card payment received: €3.30');
    expect(reopened.getAttribute('data-state')).toBe('open');
    act(() => {
      reopened.dispatchEvent(new Event('transitionend', { bubbles: true }));
    });
    expect(pill()).not.toBeNull();
  });

  it('unmounts immediately when covered and falls back on a timer if transitionend never fires', () => {
    render(
      <Coverable covered={false}>
        <TillMessage {...baseProps()} />
      </Coverable>,
    );
    render(
      <Coverable covered={false}>
        <TillMessage {...baseProps({ sale: { at: 'recorded', sale: sampleSale(5) } })} />
      </Coverable>,
    );
    render(
      <Coverable covered>
        <TillMessage {...baseProps()} />
      </Coverable>,
    );
    expect(pill()).toBeNull();

    render(
      <Coverable covered={false}>
        <TillMessage {...baseProps({ sale: { at: 'recorded', sale: sampleSale(6) } })} />
      </Coverable>,
    );
    render(
      <Coverable covered={false}>
        <TillMessage {...baseProps()} />
      </Coverable>,
    );
    expect(pill()!.getAttribute('data-state')).toBe('closed');
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(pill()).toBeNull();
  });
});
