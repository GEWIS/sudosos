import { describe, expect, it } from 'vitest';
import type { UserSyncPreviewResponse } from '@sudosos/api';
import {
  userSyncCounts,
  userSyncDisplayName,
  userSyncErrorMessage,
  userSyncPhase,
  userSyncRunLabelKey,
  userSyncSourceLabelKey,
  USER_SYNC_SOURCE_OPTIONS,
} from './user-sync.pure';

const PREVIEW: UserSyncPreviewResponse = {
  task: { id: 1, type: 'user-sync-preview', status: 'completed', attempts: 1, maxAttempts: 5, retryable: false,
    progress: { passed: 1, failed: 1, skipped: 1, total: 3, unchecked: 0 } },
  _pagination: { count: 3, take: 50, skip: 0 },
  records: [
    { id: 1, outcome: 'passed', firstName: 'Ada', lastName: 'Lovelace', type: 'MEMBER' },
    { id: 2, outcome: 'failed', firstName: '', lastName: '', type: 'MEMBER' },
    { id: 3, outcome: 'skipped', firstName: 'Organ', lastName: '', type: 'ORGAN' },
  ],
};

describe('userSyncPhase', () => {
  it('distinguishes first-run loading from refreshing and loaded states', () => {
    expect(userSyncPhase(false, false)).toBe('idle');
    expect(userSyncPhase(true, false)).toBe('loading');
    expect(userSyncPhase(true, true)).toBe('refreshing');
    expect(userSyncPhase(false, true)).toBe('loaded');
  });
});

describe('userSyncCounts and request labels', () => {
  it('counts every category and treats missing data as zero', () => {
    expect(userSyncCounts(PREVIEW)).toEqual({ passed: 1, failed: 1, skipped: 1, total: 3, unchecked: 0 });
    expect(userSyncCounts(null)).toEqual({ passed: 0, failed: 0, skipped: 0, total: 0 });
  });

  it('switches the run button label once results exist', () => {
    expect(userSyncRunLabelKey(false)).toBe('operations.userSync.run');
    expect(userSyncRunLabelKey(true)).toBe('operations.userSync.runAgain');
  });

  it('maps source options to locale keys without losing the selection', () => {
    expect(USER_SYNC_SOURCE_OPTIONS.map((option) => option.value)).toEqual([
      'ALL',
      'LDAP',
      'GEWISDB',
    ]);
    expect(userSyncSourceLabelKey('ALL')).toBe('operations.userSync.sources.all');
    expect(userSyncSourceLabelKey('LDAP')).toBe('operations.userSync.sources.ldap');
    expect(userSyncSourceLabelKey('GEWISDB')).toBe('operations.userSync.sources.gewisdb');
  });
});

describe('userSyncDisplayName', () => {
  it('joins available names and falls back to the id when both are blank', () => {
    expect(userSyncDisplayName({ id: 1, firstName: 'Ada', lastName: 'Lovelace' })).toBe('Ada Lovelace');
    expect(userSyncDisplayName({ id: 2, firstName: '', lastName: 'Member' })).toBe('Member');
    expect(userSyncDisplayName({ id: 3, firstName: '  ', lastName: '' })).toBe('#3');
  });
});

describe('userSyncErrorMessage', () => {
  it('keeps non-empty messages and falls back otherwise', () => {
    expect(userSyncErrorMessage(new Error('GEWISDB is not ready for syncing'), 'Fallback')).toBe(
      'GEWISDB is not ready for syncing',
    );
    expect(userSyncErrorMessage({ message: 'No sync services are available.' }, 'Fallback')).toBe(
      'No sync services are available.',
    );
    expect(userSyncErrorMessage(new Error('  '), 'Fallback')).toBe('Fallback');
    expect(userSyncErrorMessage(null, 'Fallback')).toBe('Fallback');
  });
});
