// @vitest-environment happy-dom
import { act } from 'react';
import { expect, it } from 'vitest';
import { button, host, mock, render, session } from '../../../test/activity-harness';
import { BalanceAndTopupView } from './views/BalanceAndTopupView';

it.each(['ORGAN', 'MEMBER'])('keeps permitted home reads and gates the preview actions for %s', (type) => {
  session(type);
  render(<BalanceAndTopupView />);
  expect(mock.recent).toHaveBeenCalledWith(1, true);
  expect(host.textContent).toContain('Your balance');
  const preview = host.querySelector('ul[aria-label="Recent activity"]');
  expect(preview?.querySelectorAll('li')).toHaveLength(2);
  expect(preview?.lastElementChild?.textContent).toContain("Entry can't be shown");
  expect(preview?.lastElementChild?.querySelector('button')).toBeNull();
  expect(host.querySelector('a[href="/activity"]') !== null).toBe(type === 'MEMBER');
  expect(preview?.querySelector('button') !== null).toBe(type === 'MEMBER');
  if (type === 'MEMBER') {
    act(() => button('Correction').click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Correction');
    expect(mock.navigate).not.toHaveBeenCalled();
  }
});
it('keeps the home balance and disables the ledger query when a history permission is missing', () => {
  session('MEMBER', 'Transfer');
  render(<BalanceAndTopupView />);
  expect(host.textContent).toContain('Your balance');
  expect(mock.recent).toHaveBeenCalledWith(1, false);
  expect(host.textContent).not.toContain('Recent activity');
  expect(host.querySelector('a[href="/activity"]')).toBeNull();
});

it('keeps a card payment’s linked purchase inside the home dialog', () => {
  mock.recent.mockReturnValue({ data: { records: [{
    type: 'transfer',
    mutation: {
      id: 8, createdAt: '2026-03-01T10:00:00Z', to: { id: 1 },
      amountInclVat: { amount: 100, currency: 'EUR', precision: 2 },
      terminalPayment: { id: 3, transactionId: 55 },
    },
  }] } });
  mock.transaction.mockReturnValue({ data: {
    id: 55, createdAt: '2026-03-01T10:00:00Z', from: { id: 1 }, createdBy: { id: 1 }, paidByTerminal: true,
    pointOfSale: { id: 2, name: 'Bar', revision: 1, useAuthentication: false },
    totalPriceInclVat: { amount: 100, currency: 'EUR', precision: 2 }, subTransactions: [],
  } });
  render(<BalanceAndTopupView />);
  act(() => button('Paid by card').click());
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(mock.transaction).toHaveBeenLastCalledWith(55, 1);
  const purchase = Array.from(dialog.querySelectorAll('button')).find((action) => action.textContent === 'Purchase at Bar')!;
  act(() => purchase.click());
  expect(mock.transaction).toHaveBeenLastCalledWith(55, 1);
  expect(dialog.querySelector('h2')?.textContent).toBe('Purchase at Bar');
  expect(dialog.textContent).toContain('Paid by card at the till.');
  expect(mock.navigate).not.toHaveBeenCalled();
});

it('holds five placeholder rows and keeps the footer link while the preview loads', () => {
  mock.recent.mockReturnValue({ isPending: true, isError: false });
  render(<BalanceAndTopupView />);
  expect(host.textContent).toContain('Recent activity');
  expect(host.querySelectorAll('[data-ledger-list] li')).toHaveLength(5);
  expect(host.querySelector('a[href="/activity"]')).not.toBeNull();
  expect(host.textContent).not.toContain('No activity yet');
});

it('shows one row and a See more link to /activity below desktop width', () => {
  const originalMatchMedia = window.matchMedia;
  window.matchMedia = (() => ({
    matches: false,
    media: '(min-width: 64rem)',
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  try {
    session('MEMBER');
    render(<BalanceAndTopupView />);
    expect(host.textContent).toContain('Last purchase');
    const preview = host.querySelector('ul[aria-label="Last purchase"]');
    expect(preview?.querySelectorAll('li')).toHaveLength(1);
    const seeMore = host.querySelector<HTMLAnchorElement>('a[href^="/activity"]');
    expect(seeMore?.textContent).toContain('See more');
  } finally {
    window.matchMedia = originalMatchMedia;
  }
});
