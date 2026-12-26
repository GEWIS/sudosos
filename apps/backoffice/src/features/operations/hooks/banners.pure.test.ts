import { describe, expect, it } from 'vitest';
import {
  bannerDateStatus,
  isBannerVisibleInPos,
  parseBannerForm,
  parseBannerImageError,
  parseBannerListSearch,
  parseBannerRequestError,
  toBannerListParams,
  toBannerRequestBody,
  toBannerSearchParams,
  toIsoFromLocalDateTime,
  toLocalDateTimeInput,
  validateBannerImageCandidate,
} from './banners.pure';

const NOW = new Date('2026-12-18T12:00:00.000Z');

describe('banner status and POS visibility', () => {
  it('derives date status with expired at end boundary', () => {
    expect(bannerDateStatus('2026-12-19T12:00:00.000Z', '2026-12-20T12:00:00.000Z', NOW)).toBe('scheduled');
    expect(bannerDateStatus('2026-12-18T12:00:00.000Z', '2026-12-19T12:00:00.000Z', NOW)).toBe('current');
    expect(bannerDateStatus('2026-12-17T12:00:00.000Z', '2026-12-18T12:00:00.000Z', NOW)).toBe('expired');
    expect(bannerDateStatus('bad', '2026-12-18T12:00:00.000Z', NOW)).toBe('unknown');
  });

  it('mirrors legacy POS visibility with inclusive date bounds and image required', () => {
    const base = {
      active: true,
      image: 'banner.png',
      startDate: '2026-12-18T12:00:00.000Z',
      endDate: '2026-12-18T12:00:00.000Z',
    };
    expect(isBannerVisibleInPos(base, NOW)).toBe(true);
    expect(isBannerVisibleInPos({ ...base, active: false }, NOW)).toBe(false);
    expect(isBannerVisibleInPos({ ...base, image: undefined }, NOW)).toBe(false);
    expect(isBannerVisibleInPos({ ...base, endDate: '2026-12-18T11:59:59.000Z' }, NOW)).toBe(false);
    expect(isBannerVisibleInPos({ ...base, startDate: '2026-12-18T12:00:01.000Z' }, NOW)).toBe(false);
  });
});

describe('banner form validation', () => {
  const valid = {
    name: '  Lunch  ',
    duration: 10,
    active: true,
    startDate: '2026-12-19T10:00',
    endDate: '2026-12-20T10:00',
  };

  it('trims the name and converts local datetime inputs to ISO', () => {
    const parsed = parseBannerForm(valid, NOW);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.name).toBe('Lunch');
    expect(parsed.data.startDate).toBe(new Date(valid.startDate).toISOString());
    expect(parsed.data.endDate).toBe(new Date(valid.endDate).toISOString());
    expect(toBannerRequestBody(parsed.data)).toMatchObject({
      name: 'Lunch',
      duration: 10,
      active: true,
    });
  });

  it('rejects invalid fields and expired or reversed windows', () => {
    const invalid = parseBannerForm({ ...valid, name: ' ', duration: 1.5 }, NOW);
    expect(invalid.success).toBe(false);
    if (invalid.success) return;
    expect(invalid.fieldErrors.name).toBe('nameRequired');
    expect(invalid.fieldErrors.duration).toBe('durationInvalid');

    const badStart = parseBannerForm({ ...valid, startDate: 'not-a-date' }, NOW);
    expect(badStart.success).toBe(false);
    if (!badStart.success) {
      expect(badStart.fieldErrors.startDate).toBe('startDateInvalid');
    }

    const badEnd = parseBannerForm({ ...valid, endDate: 'not-a-date' }, NOW);
    expect(badEnd.success).toBe(false);
    if (!badEnd.success) {
      expect(badEnd.fieldErrors.endDate).toBe('endDateInvalid');
    }

    const stringDuration = parseBannerForm({ ...valid, duration: '12' }, NOW);
    expect(stringDuration.success).toBe(true);
    if (stringDuration.success) {
      expect(stringDuration.data.duration).toBe(12);
    }

    const emptyDuration = parseBannerForm({ ...valid, duration: '' }, NOW);
    expect(emptyDuration.success).toBe(false);
    if (!emptyDuration.success) {
      expect(emptyDuration.fieldErrors.duration).toBe('durationInvalid');
    }

    const expired = parseBannerForm(
      { ...valid, startDate: '2026-12-16T10:00', endDate: '2026-12-17T10:00' },
      NOW,
    );
    expect(expired.success).toBe(false);
    if (!expired.success) {
      expect(expired.fieldErrors.endDate).toBe('endDateInPast');
    }

    const reversed = parseBannerForm(
      { ...valid, startDate: '2026-12-20T10:00', endDate: '2026-12-19T10:00' },
      NOW,
    );
    expect(reversed.success).toBe(false);
    if (!reversed.success) {
      expect(reversed.fieldErrors.endDate).toBe('endDateBeforeStart');
    }
  });

  it('round-trips datetime-local display values', () => {
    const iso = new Date(valid.startDate).toISOString();
    expect(toIsoFromLocalDateTime(toLocalDateTimeInput(iso))).toBe(iso);
    expect(toIsoFromLocalDateTime('')).toBeNull();
    expect(toIsoFromLocalDateTime('not-a-date')).toBeNull();
    expect(toLocalDateTimeInput('not-a-date')).toBe('');
  });
});

describe('banner list search params', () => {
  it('parses strict values and defaults', () => {
    expect(parseBannerListSearch({})).toEqual({ order: 'DESC', page: 1, pageSize: 20 });
    expect(
      parseBannerListSearch({
        active: 'false',
        expired: true,
        order: 'ASC',
        page: '3',
        pageSize: '50',
      }),
    ).toEqual({ active: false, expired: true, order: 'ASC', page: 3, pageSize: 50 });
    expect(
      parseBannerListSearch({
        active: 'garbage',
        page: '-1',
        pageSize: '7',
        order: 'NOPE',
      }),
    ).toEqual({
      order: 'DESC',
      page: 1,
      pageSize: 20,
    });
  });

  it('passes strict filters to the API params', () => {
    expect(toBannerSearchParams({ order: 'DESC', page: 1, pageSize: 20 })).toEqual({
      active: undefined,
      expired: undefined,
      order: undefined,
      page: undefined,
      pageSize: undefined,
    });
    expect(
      toBannerSearchParams({ active: false, expired: true, order: 'ASC', page: 3, pageSize: 50 }),
    ).toEqual({
      active: 'false',
      expired: 'true',
      order: 'ASC',
      page: '3',
      pageSize: '50',
    });
    expect(
      toBannerListParams({ active: true, expired: false, order: 'ASC', page: 3, pageSize: 50 }),
    ).toEqual({
      active: true,
      expired: false,
      order: 'ASC',
      take: 50,
      skip: 100,
    });
  });
});

describe('banner image pre-check', () => {
  it('accepts valid format, resolution and 8:1 tolerance', () => {
    expect(validateBannerImageCandidate({ type: 'image/png', width: 1024, height: 128 })).toEqual({ valid: true });
    expect(validateBannerImageCandidate({ type: 'image/jpeg', width: 640, height: 100 }).valid).toBe(true);
  });

  it('rejects wrong format, format sniffed from type, small size and aspect ratio', () => {
    expect(validateBannerImageCandidate({ type: 'image/bmp', width: 1024, height: 128 })).toMatchObject({
      valid: false,
      code: 'imageUnsupportedFormat',
    });
    expect(validateBannerImageCandidate({ type: 'image/png', width: 511, height: 64 })).toMatchObject({
      valid: false,
      code: 'imageTooSmall',
    });
    expect(validateBannerImageCandidate({ type: 'image/png', width: 639, height: 100 })).toMatchObject({
      valid: false,
      code: 'imageWrongAspect',
    });
    expect(validateBannerImageCandidate({ type: 'image/png', width: 960, height: 100 }).valid).toBe(true);
    expect(validateBannerImageCandidate({ type: 'image/png', width: 961, height: 100 }).valid).toBe(false);
  });
});

describe('banner error parsing', () => {
  it('extracts field-prefixed server validation errors', () => {
    const parsed = parseBannerRequestError({
      status: 400,
      message: 'Validation failed',
      details: { valid: false, errors: ['name: Name cannot be empty.', 'endDate: End date cannot be in the past.'] },
    });
    expect(parsed.messages).toHaveLength(2);
    expect(parsed.fieldErrors).toEqual({
      name: 'Name cannot be empty.',
      endDate: 'End date cannot be in the past.',
    });
  });

  it('keeps structured BannerErrorResponse and plain-string image errors readable', () => {
    expect(
      parseBannerImageError({
        status: 400,
        message: 'Bad Request',
        details: { code: 'INVALID_UPLOAD', message: 'Image aspect ratio must be 8:1 (+/- 20%).' },
      }),
    ).toBe('Image aspect ratio must be 8:1 (+/- 20%).');
    expect(parseBannerImageError({ status: 404, message: 'Banner not found' })).toBe('Banner not found');
    expect(parseBannerRequestError({ message: 'Boom' })).toEqual({ messages: ['Boom'], fieldErrors: {} });
    expect(parseBannerRequestError({ details: { valid: false, errors: [] } })).toEqual({
      messages: ['Request failed.'],
      fieldErrors: {},
    });
    expect(
      parseBannerRequestError({
        details: {
          valid: false,
          errors: ['name:', 'name: First error.', 'name: Second error.', 42],
        },
      }),
    ).toEqual({
      messages: ['name:', 'name: First error.', 'name: Second error.'],
      fieldErrors: { name: 'name:' },
    });
    expect(parseBannerImageError('raw failure')).toBe('raw failure');
    expect(parseBannerImageError(undefined)).toBe('Request failed.');
  });
});
