import { describe, expect, it } from 'vitest';
import {
  parseFinancialReportingSearch,
  toFinancialReportingParams,
  transfersLinkParams,
} from './search.pure';

const TODAY = '2026-12-24';
const STRIPE = { fromDate: '2024-09-30T09:59:59.999Z', tillDate: '2024-10-22T10:00:01.000Z' };
const OCTOBER = {
  tab: 'overview',
  since: '2024-10-01',
  until: '2024-10-31',
  stripeSince: STRIPE.fromDate,
  stripeUntil: STRIPE.tillDate,
  open: 'stripe,sellerPayouts',
  deleted: '1',
};

describe('financial reporting search params', () => {
  it('survives a round trip through the URL', () => {
    const search = parseFinancialReportingSearch(OCTOBER, TODAY);
    expect(search).toMatchObject({ stripe: STRIPE, open: ['stripe', 'sellerPayouts'], showDeleted: true });
    expect(toFinancialReportingParams(search, TODAY)).toEqual(OCTOBER);
  });

  it('leaves the defaults out of the URL', () => {
    expect(toFinancialReportingParams(parseFinancialReportingSearch({}, TODAY), TODAY)).toEqual({});
  });

  it('keeps the original fiscal year with a Stripe period even when opened next year', () => {
    const current = parseFinancialReportingSearch({
      stripeSince: '2026-07-01T10:00:00.000Z',
      stripeUntil: '2026-10-01T10:00:00.000Z',
    }, TODAY);
    const params = toFinancialReportingParams(current, TODAY);
    expect(parseFinancialReportingSearch(params, '2027-07-01')).toEqual(current);
  });

  it('drops invalid values and half or reversed Stripe periods', () => {
    const invalid = { tab: 'nope', open: 'fines,evil', deleted: 'yes', stripeSince: STRIPE.fromDate };
    expect(parseFinancialReportingSearch(invalid, TODAY)).toEqual({
      tab: undefined,
      since: '2026-07-01',
      until: '2027-06-30',
      stripe: undefined,
      open: ['fines'],
      showDeleted: false,
    });
    const reversed = { stripeSince: STRIPE.tillDate, stripeUntil: STRIPE.fromDate };
    expect(parseFinancialReportingSearch(reversed, TODAY).stripe).toBeUndefined();
  });

  it('links Stripe categories to the Stripe period and the others to the period', () => {
    const search = parseFinancialReportingSearch(OCTOBER, TODAY);
    expect(transfersLinkParams(search, 'deposit')).toEqual({
      tab: 'transfers',
      category: 'deposit',
      since: STRIPE.fromDate,
      until: STRIPE.tillDate,
    });
    expect(transfersLinkParams(search, 'sellerPayout', 7)).toEqual({
      tab: 'transfers',
      category: 'sellerPayout',
      since: '2024-10-01',
      until: '2024-10-31',
      from: '7',
    });
    expect(transfersLinkParams({ ...search, stripe: undefined }, 'deposit').since).toBe('2024-10-01');
  });
});
