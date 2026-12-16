// @vitest-environment happy-dom
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { button, host, mock, render, session } from '../../../test/activity-harness';
import { ActivityView } from './views/ActivityView';

it.each([
  ['ORGAN', '', {}],
  ['POINT_OF_SALE', '', {}],
  ['MEMBER', 'Transaction', {}],
  ['INVOICE', 'Transfer', {}],
  ['LOCAL_ADMIN', '', { posId: 3 }],
] as const)('denies the activity page before querying for %s / %s / %j', (type, denied, claims) => {
  session(type, denied, claims);
  render(<ActivityView />);
  expect(host.textContent).toContain('This account does not have access.');
  expect(mock.page).not.toHaveBeenCalled();
});

it.each(['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE', 'VOUCHER'])(
  'shows %s the ledger and retains its filters on paging',
  (type) => {
    session(type);
    const search = { page: 1, fromDate: '2000-01-03T00:00:00Z' };
    mock.search.mockReturnValue(search);
    render(<ActivityView />);
    expect(mock.page).toHaveBeenCalledWith(1, { ...search, tillDate: undefined });
    expect(host.textContent).toContain('Correction');
    expect(host.textContent).toContain("Entry can't be shown");
    expect(button('Newer').disabled).toBe(true);
    act(() => button('Older').click());
    expect(mock.navigate).toHaveBeenCalledWith(
      expect.objectContaining({ search: { ...search, page: 2 }, resetScroll: true }),
    );
    mock.search.mockReturnValue({ ...search, page: 2 });
    render(<ActivityView />);
    expect(button('Older').disabled).toBe(true);
    act(() => button('Newer').click());
    expect(mock.navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search, resetScroll: true }),
    );
  },
);

it('renders pending, retryable and off-end pages', () => {
  mock.search.mockReturnValue({ page: 3 });
  mock.page.mockReturnValue({ isPending: true });
  render(<ActivityView />);
  expect(host.querySelector('[role=status]')?.textContent).toContain('Loading activity');
  const refetch = vi.fn();
  mock.page.mockReturnValue({ isError: true, refetch });
  render(<ActivityView />);
  act(() => button('Try again').click());
  expect(refetch).toHaveBeenCalledOnce();
  mock.page.mockReturnValue({ isSuccess: true, data: { records: [], _pagination: { count: 1 } } });
  render(<ActivityView />);
  expect(host.textContent).toContain('There is nothing on this page');
  expect(host.querySelector('a')?.textContent).toBe('Go to the first page');
});
