import type {} from '@tanstack/react-router';

export interface BreadcrumbCrumb {
  readonly label: string;
  readonly to: string;
  readonly params?: Readonly<Record<string, string>>;
  readonly search?: Readonly<Record<string, string>>;
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    breadcrumbTrail?: readonly BreadcrumbCrumb[];
  }
}

export const MAX_BREADCRUMB_TRAIL = 4;

function isStringRecord(value: unknown): value is Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((entry) => typeof entry === 'string');
}

function isValidCrumb(value: unknown): value is BreadcrumbCrumb {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.label !== 'string' || record.label.trim().length === 0) return false;
  if (typeof record.to !== 'string' || record.to.trim().length === 0) return false;
  if (record.params !== undefined && !isStringRecord(record.params)) return false;
  if (record.search !== undefined && !isStringRecord(record.search)) return false;
  return true;
}

function serializeRecord(record: Readonly<Record<string, string>> | undefined): string {
  if (!record) return '';
  return Object.keys(record)
    .sort()
    .map((key) => `${key}=${record[key] ?? ''}`)
    .join('&');
}

export function crumbKey(crumb: Pick<BreadcrumbCrumb, 'to' | 'params' | 'search'>): string {
  return `${crumb.to}|${serializeRecord(crumb.params)}|${serializeRecord(crumb.search)}`;
}

export function readBreadcrumbTrail(state: unknown): readonly BreadcrumbCrumb[] {
  if (typeof state !== 'object' || state === null) return [];
  const raw = (state as Record<string, unknown>).breadcrumbTrail;
  if (!Array.isArray(raw)) return [];
  return raw.filter(isValidCrumb);
}

export function resolveBreadcrumbTrail(
  state: unknown,
  fallback: BreadcrumbCrumb,
  currentKey?: string,
): readonly BreadcrumbCrumb[] {
  const stored = readBreadcrumbTrail(state);
  if (stored.length === 0) return [fallback];
  const trimmed =
    currentKey !== undefined && stored.length > 0 && crumbKey(stored[stored.length - 1]!) === currentKey
      ? stored.slice(0, -1)
      : stored;
  return trimmed.length > 0 ? trimmed : [fallback];
}

export function extendBreadcrumbTrail(
  currentTrail: readonly BreadcrumbCrumb[],
  nextCrumb: BreadcrumbCrumb,
): readonly BreadcrumbCrumb[] {
  const nextKey = crumbKey(nextCrumb);
  const existingIndex = currentTrail.findIndex((crumb) => crumbKey(crumb) === nextKey);
  if (existingIndex !== -1) {
    return currentTrail.slice(0, existingIndex + 1);
  }
  const combined = [...currentTrail, nextCrumb];
  if (combined.length <= MAX_BREADCRUMB_TRAIL) {
    return combined;
  }
  return [combined[0]!, ...combined.slice(-(MAX_BREADCRUMB_TRAIL - 1))];
}

export function breadcrumbLinkState(trail: readonly BreadcrumbCrumb[]): {
  breadcrumbTrail: readonly BreadcrumbCrumb[];
} {
  return { breadcrumbTrail: trail };
}
