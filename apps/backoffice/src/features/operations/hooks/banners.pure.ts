import { z } from 'zod';
import type { BannerListParams, BannerOrder, BannerRequest } from '@sudosos/api';

export const DEFAULT_BANNER_TAKE = 25;

export type BannerDateStatus = 'scheduled' | 'current' | 'expired' | 'unknown';
export type BannerField = 'name' | 'duration' | 'active' | 'startDate' | 'endDate';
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
  take: number;
  skip: number;
}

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
  banner: Pick<BannerFormValues, 'active' | 'startDate' | 'endDate'> & { image?: string },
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
): { success: true; data: BannerFormValues } | { success: false; fieldErrors: BannerFieldErrors } {
  const duration =
    typeof input.duration === 'number'
      ? input.duration
      : input.duration.trim().length === 0
        ? Number.NaN
        : Number(input.duration);

  const schema = z
    .object({
      name: z.string().trim().min(1, 'Name is required.'),
      duration: z
        .number({ error: 'Duration must be a positive whole number of seconds.' })
        .int('Duration must be a positive whole number of seconds.')
        .positive('Duration must be a positive whole number of seconds.'),
      active: z.boolean(),
      startDate: z.string().min(1, 'Start date is required.'),
      endDate: z.string().min(1, 'End date is required.'),
    })
    .superRefine((value, ctx) => {
      const start = parseTime(value.startDate);
      const end = parseTime(value.endDate);
      if (value.startDate.length > 0 && !Number.isFinite(start)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['startDate'], message: 'Start date is invalid.' });
      }
      if (value.endDate.length > 0 && !Number.isFinite(end)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['endDate'], message: 'End date is invalid.' });
      }
      if (Number.isFinite(start) && Number.isFinite(end)) {
        if (end <= start) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['endDate'],
            message: 'End date must be after the start date.',
          });
        }
        if (end <= now.getTime()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['endDate'],
            message: 'End date cannot be in the past.',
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
    const startDate = toIsoFromLocalDateTime(result.data.startDate);
    const endDate = toIsoFromLocalDateTime(result.data.endDate);
    if (!startDate || !endDate) {
      return { success: false, fieldErrors: { endDate: 'Dates are invalid.' } };
    }
    return {
      success: true,
      data: {
        name: result.data.name.trim(),
        duration: result.data.duration,
        active: result.data.active,
        startDate,
        endDate,
      },
    };
  }

  const fieldErrors: BannerFieldErrors = {};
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
      fieldErrors[field] = issue.message;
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
  const parsePositiveInteger = (value: unknown, fallback: number, allowZero: boolean): number => {
    const candidate = typeof value === 'number' ? value : Number(value);
    if (!Number.isInteger(candidate) || candidate < (allowZero ? 0 : 1)) return fallback;
    return candidate;
  };
  const active = parseBoolean(raw.active);
  const expired = parseBoolean(raw.expired);
  const order = raw.order === 'ASC' || raw.order === 'DESC' ? raw.order : 'DESC';
  const take = parsePositiveInteger(raw.take, DEFAULT_BANNER_TAKE, false);
  const skip = parsePositiveInteger(raw.skip, 0, true);
  return {
    ...(active !== undefined ? { active } : {}),
    ...(expired !== undefined ? { expired } : {}),
    order,
    take,
    skip,
  };
}

export function toBannerSearchParams(
  search: BannerListSearch,
): Record<string, string | undefined> {
  return {
    active: search.active === undefined ? undefined : String(search.active),
    expired: search.expired === undefined ? undefined : String(search.expired),
    order: search.order === 'DESC' ? undefined : search.order,
    take: search.take === DEFAULT_BANNER_TAKE ? undefined : String(search.take),
    skip: search.skip === 0 ? undefined : String(search.skip),
  };
}

export function toBannerListParams(search: BannerListSearch): BannerListParams {
  return {
    take: search.take,
    skip: search.skip,
    order: search.order,
    ...(search.active !== undefined ? { active: search.active } : {}),
    ...(search.expired !== undefined ? { expired: search.expired } : {}),
  };
}

export function validateBannerImageCandidate(candidate: {
  type: string;
  width: number;
  height: number;
}): { valid: true } | { valid: false; reason: string } {
  const format = MIME_TO_FORMAT[candidate.type] ?? 'unknown';
  if (
    !BANNER_IMAGE_REQUIREMENTS.allowedFormats.some((allowed) => allowed === format)
  ) {
    return {
      valid: false,
      reason: `Unsupported image format (${format}). Allowed formats: ${BANNER_IMAGE_REQUIREMENTS.allowedFormats.join(', ')}.`,
    };
  }
  if (
    candidate.width < BANNER_IMAGE_REQUIREMENTS.minWidth ||
    candidate.height < BANNER_IMAGE_REQUIREMENTS.minHeight
  ) {
    return {
      valid: false,
      reason: `Image resolution must be at least ${BANNER_IMAGE_REQUIREMENTS.minWidth}x${BANNER_IMAGE_REQUIREMENTS.minHeight}px (received ${candidate.width}x${candidate.height}px).`,
    };
  }
  const ratio = candidate.width / candidate.height;
  const ratioDiff =
    Math.abs(ratio - BANNER_IMAGE_REQUIREMENTS.aspectRatio) /
    BANNER_IMAGE_REQUIREMENTS.aspectRatio;
  if (ratioDiff > BANNER_IMAGE_REQUIREMENTS.aspectRatioTolerance) {
    return {
      valid: false,
      reason: `Image aspect ratio must be ${BANNER_IMAGE_REQUIREMENTS.aspectRatioLabel} (+/- ${Math.round(BANNER_IMAGE_REQUIREMENTS.aspectRatioTolerance * 100)}%).`,
    };
  }
  return { valid: true };
}

function errorMessage(error: unknown): string {
  if (typeof error === 'string' && error.length > 0) return error;
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string' &&
    error.message.length > 0
  ) {
    return error.message;
  }
  return 'Request failed.';
}

export function parseBannerRequestError(error: unknown): {
  messages: string[];
  fieldErrors: BannerFieldErrors;
} {
  let raw: unknown = undefined;
  if (typeof error === 'object' && error !== null && 'details' in error) {
    raw = error.details;
  }
  const candidates =
    typeof raw === 'object' &&
    raw !== null &&
    'errors' in raw &&
    Array.isArray(raw.errors)
      ? raw.errors.filter((item): item is string => typeof item === 'string')
      : [errorMessage(error)];
  const messages = candidates.length > 0 ? candidates : [errorMessage(error)];
  const fieldErrors: BannerFieldErrors = {};
  for (const message of messages) {
    const match = /^(name|duration|active|startDate|endDate):\s*(.*)$/i.exec(message);
    if (!match) continue;
    const field = match[1] as BannerField;
    if (fieldErrors[field] === undefined) fieldErrors[field] = match[2] || message;
  }
  return { messages, fieldErrors };
}

export function parseBannerImageError(error: unknown): string {
  return errorMessage(error);
}
