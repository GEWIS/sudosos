import { z } from 'zod';
import type { BannerListParams, BannerOrder, BannerRequest } from '@sudosos/api';
import {
  DEFAULT_TABLE_PAGE_SIZE,
  parseTablePageSize,
  type TablePageSize,
} from '../../../lib/table-search.pure';

export type BannerDateStatus = 'scheduled' | 'current' | 'expired' | 'unknown';
export type BannerField = 'name' | 'duration' | 'active' | 'startDate' | 'endDate';
export type BannerValidationKey =
  | 'nameRequired'
  | 'durationInvalid'
  | 'startDateRequired'
  | 'startDateInvalid'
  | 'endDateRequired'
  | 'endDateInvalid'
  | 'endDateBeforeStart'
  | 'endDateInPast';
export type BannerValidationErrors = Partial<Record<BannerField, BannerValidationKey>>;
export type BannerFieldErrors = Partial<Record<BannerField, string>>;

export interface BannerFormValues {
  name: string;
  duration: number;
  active: boolean;
  startDate: string;
  endDate: string;
}

export interface BannerListSearch {
  active?: boolean;
  expired?: boolean;
  order: BannerOrder;
  page: number;
  pageSize: TablePageSize;
}

export type BannerImageValidationResult =
  | { valid: true }
  | {
      valid: false;
      code: 'imageUnsupportedFormat';
      params: { format: string; allowed: string };
    }
  | {
      valid: false;
      code: 'imageTooSmall';
      params: { minWidth: number; minHeight: number; width: number; height: number };
    }
  | {
      valid: false;
      code: 'imageWrongAspect';
      params: { ratio: string; tolerance: number };
    };

export const BANNER_IMAGE_REQUIREMENTS = {
  allowedFormats: ['png', 'jpeg', 'webp', 'gif'] as const,
  minWidth: 512,
  minHeight: 64,
  aspectRatio: 8,
  aspectRatioTolerance: 0.2,
  aspectRatioLabel: '8:1',
};

const MIME_TO_FORMAT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function parseTime(value: string): number {
  return new Date(value).getTime();
}

export function bannerDateStatus(
  startDate: string,
  endDate: string,
  now: Date = new Date(),
): BannerDateStatus {
  const start = parseTime(startDate);
  const end = parseTime(endDate);
  const current = now.getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 'unknown';
  if (end <= current) return 'expired';
  if (start > current) return 'scheduled';
  return 'current';
}

export function isBannerVisibleInPos(
  banner: Pick<BannerFormValues, 'active' | 'startDate' | 'endDate'> & { image?: string | null },
  now: Date = new Date(),
): boolean {
  const start = parseTime(banner.startDate);
  const end = parseTime(banner.endDate);
  const current = now.getTime();
  return (
    typeof banner.image === 'string' &&
    banner.image.length > 0 &&
    banner.active &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    start <= current &&
    end >= current
  );
}

export function toIsoFromLocalDateTime(value: string): string | null {
  if (value.trim().length === 0) return null;
  const date = new Date(value);
  const time = date.getTime();
  return Number.isFinite(time) ? date.toISOString() : null;
}

export function toLocalDateTimeInput(isoValue: string): string {
  const date = new Date(isoValue);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseBannerForm(
  input: {
    name: string;
    duration: number | string;
    active: boolean;
    startDate: string;
    endDate: string;
  },
  now: Date = new Date(),
):
  | { success: true; data: BannerFormValues }
  | { success: false; fieldErrors: BannerValidationErrors } {
  const duration =
    typeof input.duration === 'number'
      ? input.duration
      : input.duration.trim().length === 0
        ? Number.NaN
        : Number(input.duration);

  const schema = z
    .object({
      name: z.string().trim().min(1, 'nameRequired'),
      duration: z
        .number({ error: 'durationInvalid' })
        .int('durationInvalid')
        .positive('durationInvalid'),
      active: z.boolean(),
      startDate: z.string().min(1, 'startDateRequired'),
      endDate: z.string().min(1, 'endDateRequired'),
    })
    .superRefine((value, ctx) => {
      const start = parseTime(value.startDate);
      const end = parseTime(value.endDate);
      if (value.startDate.length > 0 && !Number.isFinite(start)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDateInvalid',
        });
      }
      if (value.endDate.length > 0 && !Number.isFinite(end)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endDate'],
          message: 'endDateInvalid',
        });
      }
      if (Number.isFinite(start) && Number.isFinite(end)) {
        if (end <= start) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['endDate'],
            message: 'endDateBeforeStart',
          });
        }
        if (end <= now.getTime()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['endDate'],
            message: 'endDateInPast',
          });
        }
      }
    });

  const result = schema.safeParse({
    name: input.name,
    duration,
    active: input.active,
    startDate: input.startDate,
    endDate: input.endDate,
  });

  if (result.success) {
    return {
      success: true,
      data: {
        name: result.data.name.trim(),
        duration: result.data.duration,
        active: result.data.active,
        startDate: new Date(result.data.startDate).toISOString(),
        endDate: new Date(result.data.endDate).toISOString(),
      },
    };
  }

  const fieldErrors: BannerValidationErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (
      (field === 'name' ||
        field === 'duration' ||
        field === 'active' ||
        field === 'startDate' ||
        field === 'endDate') &&
      fieldErrors[field] === undefined
    ) {
      fieldErrors[field] = issue.message as BannerValidationKey;
    }
  }
  return { success: false, fieldErrors };
}

export function toBannerRequestBody(values: BannerFormValues): BannerRequest {
  return {
    name: values.name,
    duration: values.duration,
    active: values.active,
    startDate: values.startDate,
    endDate: values.endDate,
  };
}

export function parseBannerListSearch(raw: Record<string, unknown>): BannerListSearch {
  const parseBoolean = (value: unknown): boolean | undefined => {
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    return undefined;
  };
  const parsePositiveInteger = (value: unknown, fallback: number): number => {
    const candidate = typeof value === 'number' ? value : Number(value);
    if (!Number.isInteger(candidate) || candidate < 1) return fallback;
    return candidate;
  };
  const active = parseBoolean(raw.active);
  const expired = parseBoolean(raw.expired);
  const order = raw.order === 'ASC' || raw.order === 'DESC' ? raw.order : 'DESC';
  const page = parsePositiveInteger(raw.page, 1);
  const pageSize = parseTablePageSize(raw.pageSize);
  return {
    ...(active !== undefined ? { active } : {}),
    ...(expired !== undefined ? { expired } : {}),
    order,
    page,
    pageSize,
  };
}

export function toBannerSearchParams(
  search: BannerListSearch,
): Record<string, string | undefined> {
  return {
    active: search.active === undefined ? undefined : String(search.active),
    expired: search.expired === undefined ? undefined : String(search.expired),
    order: search.order === 'DESC' ? undefined : search.order,
    page: search.page === 1 ? undefined : String(search.page),
    pageSize: search.pageSize === DEFAULT_TABLE_PAGE_SIZE ? undefined : String(search.pageSize),
  };
}

export function toBannerListParams(search: BannerListSearch): BannerListParams {
  return {
    take: search.pageSize,
    skip: (search.page - 1) * search.pageSize,
    order: search.order,
    ...(search.active !== undefined ? { active: search.active } : {}),
    ...(search.expired !== undefined ? { expired: search.expired } : {}),
  };
}

export function validateBannerImageCandidate(candidate: {
  type: string;
  width: number;
  height: number;
}): BannerImageValidationResult {
  const format = MIME_TO_FORMAT[candidate.type] ?? 'unknown';
  if (!BANNER_IMAGE_REQUIREMENTS.allowedFormats.some((allowed) => allowed === format)) {
    return {
      valid: false,
      code: 'imageUnsupportedFormat',
      params: {
        format,
        allowed: BANNER_IMAGE_REQUIREMENTS.allowedFormats.join(', '),
      },
    };
  }
  if (
    candidate.width < BANNER_IMAGE_REQUIREMENTS.minWidth ||
    candidate.height < BANNER_IMAGE_REQUIREMENTS.minHeight
  ) {
    return {
      valid: false,
      code: 'imageTooSmall',
      params: {
        minWidth: BANNER_IMAGE_REQUIREMENTS.minWidth,
        minHeight: BANNER_IMAGE_REQUIREMENTS.minHeight,
        width: candidate.width,
        height: candidate.height,
      },
    };
  }
  const ratio = candidate.width / candidate.height;
  const ratioDiff =
    Math.abs(ratio - BANNER_IMAGE_REQUIREMENTS.aspectRatio) /
    BANNER_IMAGE_REQUIREMENTS.aspectRatio;
  if (ratioDiff > BANNER_IMAGE_REQUIREMENTS.aspectRatioTolerance) {
    return {
      valid: false,
      code: 'imageWrongAspect',
      params: {
        ratio: BANNER_IMAGE_REQUIREMENTS.aspectRatioLabel,
        tolerance: Math.round(BANNER_IMAGE_REQUIREMENTS.aspectRatioTolerance * 100),
      },
    };
  }
  return { valid: true };
}

function errorMessage(error: unknown, fallback = 'Request failed.'): string {
  if (typeof error === 'string' && error.length > 0) return error;
  if (
    typeof error === 'object' &&
    error !== null &&
    'details' in error &&
    typeof error.details === 'object' &&
    error.details !== null &&
    'message' in error.details &&
    typeof error.details.message === 'string' &&
    error.details.message.length > 0
  ) {
    return error.details.message;
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string' &&
    error.message.length > 0
  ) {
    return error.message;
  }
  return fallback;
}

export function parseBannerRequestError(
  error: unknown,
  fallback = 'Request failed.',
): {
  messages: string[];
  fieldErrors: BannerFieldErrors;
} {
  let raw: unknown = undefined;
  if (typeof error === 'object' && error !== null && 'details' in error) {
    raw = error.details;
  }
  const candidates =
    typeof raw === 'object' && raw !== null && 'errors' in raw && Array.isArray(raw.errors)
      ? raw.errors.filter((item): item is string => typeof item === 'string')
      : [errorMessage(error, fallback)];
  const messages = candidates.length > 0 ? candidates : [errorMessage(error, fallback)];
  const fieldErrors: BannerFieldErrors = {};
  for (const message of messages) {
    const match = /^(name|duration|active|startDate|endDate):\s*(.*)$/i.exec(message);
    if (!match) continue;
    const field = match[1] as BannerField;
    if (fieldErrors[field] === undefined) fieldErrors[field] = match[2] || message;
  }
  return { messages, fieldErrors };
}

export function parseBannerImageError(error: unknown, fallback = 'Request failed.'): string {
  return errorMessage(error, fallback);
}
