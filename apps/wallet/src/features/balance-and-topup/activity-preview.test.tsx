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
  render(<BalanceAndTopupView />);
  act(() => button('Paid by card').click());
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  const purchase = Array.from(dialog.querySelectorAll('button')).find((action) => action.textContent === 'Paid for purchase #55')!;
  act(() => purchase.click());
  expect(mock.transaction).toHaveBeenLastCalledWith(55, 1);
  expect(dialog.textContent).toContain("This entry no longer exists or isn't yours");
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
