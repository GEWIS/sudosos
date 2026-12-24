import { ApiError, type VatGroupResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  formatRate,
  parseRate,
  vatGroupErrorKey,
  vatGroupFormSchema,
  visibleVatGroups,
} from './vat-groups.pure';

const form = (patch: object) =>
  vatGroupFormSchema.safeParse({ name: 'Low', percentage: '9', hidden: false, ...patch });
const firstError = (patch: object) => form(patch).error?.issues[0]?.message;

describe('VAT group form', () => {
  it('trims the name and accepts rates from 0 to 100 with two decimals', () => {
    expect(form({ name: '  Low 9%  ' }).data?.name).toBe('Low 9%');
    for (const percentage of ['0', '9', '21,5', '10.25', '100']) {
      expect(form({ percentage }).success).toBe(true);
    }
    expect(parseRate(' 21,5 ')).toBe(21.5);
    expect(formatRate(21.5, 'nl')).toBe('21,5');
  });

  it('refuses what the server refuses', () => {
    expect(firstError({ name: '   ' })).toBe('nameRequired');
    expect(firstError({ name: 'x'.repeat(256) })).toBe('nameTooLong');
    for (const percentage of ['', '-1', '100.01', '210', 'abc', '1e1']) {
      expect(firstError({ percentage })).toBe('rateInvalid');
    }
  });
});

describe('VAT group errors and list', () => {
  it('explains the refusals of the server', () => {
    const refusal = (code: string) => new ApiError(409, 'refused', { code, message: '' });
    expect(vatGroupErrorKey(refusal('VAT_GROUP_IN_USE'))).toBe('inUse');
    expect(vatGroupErrorKey(refusal('VAT_GROUP_CONFIGURED'))).toBe('configured');
    expect(vatGroupErrorKey(refusal('SOMETHING_ELSE'))).toBe('generic');
    expect(vatGroupErrorKey(new Error('offline'))).toBe('generic');
  });

  it('lists deleted groups last, and only on request', () => {
    const group = (id: number, name: string, deleted = false) =>
      ({ id, name, percentage: 21, hidden: false, deleted }) as VatGroupResponse;
    const groups = [group(1, 'Old', true), group(2, 'Low'), group(3, 'High')];
    expect(visibleVatGroups(groups, false).map(({ id }) => id)).toEqual([3, 2]);
    expect(visibleVatGroups(groups, true).map(({ id }) => id)).toEqual([3, 2, 1]);
  });
});
