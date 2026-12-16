// @vitest-environment happy-dom
import { act } from 'react';
import { expect, it } from 'vitest';
import { button, host, mock, render, session } from '../../../test/activity-harness';
import { BalanceAndTopupView } from './views/BalanceAndTopupView';

it.each(['ORGAN', 'MEMBER'])('keeps permitted home reads and gates both preview links for %s', (type) => {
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
    expect(mock.navigate).toHaveBeenCalledWith({
      to: '/activity',
      search: { page: 1, entry: 'transfer-8' },
      state: { activityOrigin: { key: 'transfer-8', scrollY: 0 } },
    });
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
