import type {
  UserSyncPreviewResponse,
  UserSyncPreviewSource,
  UserSyncResultUser,
} from '@sudosos/api';

export type UserSyncPhase = 'idle' | 'loading' | 'refreshing' | 'loaded';
export type UserSyncCategory = 'passed' | 'failed' | 'skipped';

export interface UserSyncCounts {
  passed: number;
  failed: number;
  skipped: number;
  total: number;
}

export interface UserSyncSourceOption {
  value: UserSyncPreviewSource;
  labelKey: string;
}

export const USER_SYNC_SOURCE_OPTIONS: readonly UserSyncSourceOption[] = [
  { value: 'ALL', labelKey: 'operations.userSync.sources.all' },
  { value: 'LDAP', labelKey: 'operations.userSync.sources.ldap' },
  { value: 'GEWISDB', labelKey: 'operations.userSync.sources.gewisdb' },
];

export const USER_SYNC_CATEGORIES: readonly UserSyncCategory[] = [
  'passed',
  'failed',
  'skipped',
];

export function userSyncSourceLabelKey(source: UserSyncPreviewSource): string {
  return (
    USER_SYNC_SOURCE_OPTIONS.find((option) => option.value === source)?.labelKey ??
    'operations.userSync.sources.all'
  );
}

export function userSyncPhase(pending: boolean, hasData: boolean): UserSyncPhase {
  if (pending) return hasData ? 'refreshing' : 'loading';
  return hasData ? 'loaded' : 'idle';
}

export function userSyncCounts(data: UserSyncPreviewResponse | null): UserSyncCounts {
  const passed = data?.users.passed.length ?? 0;
  const failed = data?.users.failed.length ?? 0;
  const skipped = data?.users.skipped.length ?? 0;
  return { passed, failed, skipped, total: passed + failed + skipped };
}

export function userSyncRunLabelKey(hasData: boolean): string {
  return hasData ? 'operations.userSync.runAgain' : 'operations.userSync.run';
}

export function userSyncDisplayName(
  user: Pick<UserSyncResultUser, 'id' | 'firstName' | 'lastName'>,
): string {
  const name = [user.firstName, user.lastName]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join(' ');
  return name.length > 0 ? name : `#${user.id}`;
}

export function userSyncErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string' &&
    error.message.trim().length > 0
  ) {
    return error.message;
  }
  return fallback;
}

export function userSyncRows(
  data: UserSyncPreviewResponse,
  category: UserSyncCategory,
): UserSyncResultUser[] {
  return data.users[category];
}
