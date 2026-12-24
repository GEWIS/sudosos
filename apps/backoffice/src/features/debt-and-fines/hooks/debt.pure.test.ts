import { ApiError } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import en from '../locales/en.json';
import {
  amsterdamLocalToIso,
  DEBT_ERROR_CODES,
  dayEndExclusiveIso,
  dayStartIso,
  debtErrorKey,
  formatPeriod,
  formatReportNumber,
  formatUserName,
  isoToAmsterdamLocal,
  parseId,
  unpaidFinesCents,
} from './debt.pure';

const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

describe('Amsterdam days and moments', () => {
  it('turns an inclusive March into exclusive moments across the clock change', () => {
    expect(dayStartIso('2025-03-01')).toBe('2025-02-28T23:00:00.000Z');
    expect(dayEndExclusiveIso('2025-03-31')).toBe('2025-03-31T22:00:00.000Z');
    expect(dayEndExclusiveIso('2025-03-30')).toBe('2025-03-30T22:00:00.000Z');
    expect(dayEndExclusiveIso('2025-10-26')).toBe('2025-10-26T23:00:00.000Z');
  });

  it('shows the last included day of a stored period', () => {
    expect(formatPeriod('2025-02-28T23:00:00.000Z', '2025-03-31T22:00:00.000Z', 'en')).toBe(
      'Mar 1, 2025 – Mar 31, 2025',
    );
    expect(formatPeriod('2025-02-28T23:00:00.000Z', '2025-03-31T12:05:09.000Z', 'en')).toBe(
      'Mar 1, 2025 – Mar 31, 2025, 14:05',
    );
  });

  it.each([
    ['2025-01-15T09:30', '2025-01-15T08:30:00.000Z'],
    ['2025-07-15T09:30', '2025-07-15T07:30:00.000Z'],
    ['2025-03-30T01:30', '2025-03-30T00:30:00.000Z'],
    ['2025-03-30T03:30', '2025-03-30T01:30:00.000Z'],
    ['2025-10-26T02:30', '2025-10-26T00:30:00.000Z'],
  ])('converts %s both ways', (local, iso) => {
    expect(amsterdamLocalToIso(local)).toBe(iso);
    expect(isoToAmsterdamLocal(iso)).toBe(local);
  });

  it('rejects incomplete, impossible and spring-forward gap moments', () => {
    for (const value of [
      '',
      '2025-01-15',
      '2025-02-30T10:00',
      '2025-01-15T25:00',
      '2025-03-30T02:30',
    ]) {
      expect(amsterdamLocalToIso(value)).toBeNull();
    }
  });
});

describe('debt display values', () => {
  it('subtracts waivers from unpaid fines', () => {
    expect(unpaidFinesCents({ fine: euros(500), fineWaived: euros(150) })).toBe(350);
    expect(unpaidFinesCents({ fine: euros(500) })).toBe(500);
    expect(unpaidFinesCents({})).toBe(0);
  });

  it('numbers reports like the PDF', () => {
    expect(formatReportNumber('fines', 1)).toBe('SDS-FR-0001');
    expect(formatReportNumber('administrativeCosts', 12345)).toBe('SDS-IC-12345');
  });

  it('shows a dash for a fine round without a stored creator', () => {
    expect(formatUserName(undefined)).toBe('-');
  });

  it('falls back to the nickname and id when a name is empty', () => {
    expect(formatUserName({ id: 3, firstName: 'Anna', lastName: 'Berg' })).toBe('Anna Berg');
    expect(formatUserName({ id: 3, firstName: '', lastName: '', nickname: 'Ann' })).toBe('Ann');
    expect(formatUserName({ id: 3, firstName: '', lastName: '' })).toBe('#3');
  });

  it('accepts only positive integer ids', () => {
    expect(parseId('12')).toBe(12);
    for (const value of ['0', '-1', '1e3', '1.5', '', undefined, 12]) {
      expect(parseId(value)).toBeNull();
    }
  });
});

describe('debtErrorKey', () => {
  const fail = (status: number, code?: string) =>
    new ApiError(status, 'failed', code ? { code } : undefined);

  it('has a message for every key', () => {
    const keys = [
      ...DEBT_ERROR_CODES,
      'validation',
      'forbidden',
      'maintenance',
      'network',
      'generic',
    ];
    expect(Object.keys(en.errors).sort()).toEqual([...keys].sort());
  });

  it('keeps codes, 403, 500, 503 and lost connections apart', () => {
    expect(debtErrorKey(fail(409, 'REPORTED_WAIVER'))).toBe('REPORTED_WAIVER');
    expect(debtErrorKey(fail(400, 'VALIDATION_ERROR'))).toBe('validation');
    expect(debtErrorKey(fail(403))).toBe('forbidden');
    expect(debtErrorKey(fail(500, 'INTERNAL_SERVER_ERROR'))).toBe('generic');
    expect(debtErrorKey(fail(503, 'MAINTENANCE_MODE'))).toBe('maintenance');
    expect(debtErrorKey(fail(0))).toBe('network');
    expect(debtErrorKey(fail(504))).toBe('network');
    expect(debtErrorKey(fail(502, 'PDF_SERVICE_FAILED'))).toBe('PDF_SERVICE_FAILED');
    expect(debtErrorKey(new TypeError('Failed to fetch'))).toBe('network');
  });
});
