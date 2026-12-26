import { parsePositiveId } from '../../../lib/format.pure';
import { parseTablePageSize } from '../../../lib/table-search.pure';
import { USER_SYNC_SOURCE_OPTIONS, USER_SYNC_CATEGORIES } from './user-sync.pure';

export const TASK_STATES = ['pending', 'processing', 'completed', 'failed'] as const;
export const TASK_TYPES = ['send-notification', 'user-sync-preview', 'nightly-user-sync'] as const;

function paging(raw: Record<string, unknown>) {
  return { page: parsePositiveId(raw.page) ?? 1, pageSize: parseTablePageSize(raw.pageSize) };
}

export function parseTaskSearch(raw: Record<string, unknown>) {
  return {
    ...paging(raw),
    status: TASK_STATES.find((state) => state === raw.status),
    type: TASK_TYPES.find((type) => type === raw.type),
    open: parsePositiveId(raw.open) ?? undefined,
  };
}

export function parsePreviewSearch(raw: Record<string, unknown>) {
  return {
    ...paging(raw),
    source: USER_SYNC_SOURCE_OPTIONS.find(({ value }) => value === raw.source)?.value ?? 'ALL',
    task: parsePositiveId(raw.task) ?? undefined,
    outcome: USER_SYNC_CATEGORIES.find((outcome) => outcome === raw.outcome) ?? 'passed',
  };
}
