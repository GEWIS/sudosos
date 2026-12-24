import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getAllAuditLogEntriesOptions } from '../generated/@tanstack/react-query.gen';
import type { AuditLogEntryResponse, GetAllAuditLogEntriesData } from '../generated/types.gen';

export const AUDIT_LOG_PAGE_SIZE = 25;
const ENTITY_HISTORY_SIZE = 50;

type AuditLogQuery = NonNullable<GetAllAuditLogEntriesData['query']>;

export type AuditLogEntityType = AuditLogEntryResponse['entityType'];
export type AuditLogAction = AuditLogEntryResponse['action'];
export type AuditLogSystemActor = NonNullable<AuditLogEntryResponse['systemActor']>;

export interface AuditLogFilters {
  page: number;
  pageSize?: number;
  entityTypes?: readonly AuditLogEntityType[];
  actions?: readonly AuditLogAction[];
  entityId?: string;
  actorId?: number;
  automated?: boolean;
  fromDate?: string;
  tillDate?: string;
}

function listOrNothing<T>(values: readonly T[] | undefined): T[] | undefined {
  return values && values.length > 0 ? [...values] : undefined;
}

function auditLogQuery(filters: AuditLogFilters): AuditLogQuery {
  const pageSize = filters.pageSize ?? AUDIT_LOG_PAGE_SIZE;
  return {
    take: pageSize,
    skip: (filters.page - 1) * pageSize,
    entityType: listOrNothing(filters.entityTypes),
    action: listOrNothing(filters.actions),
    entityId: filters.entityTypes?.length === 1 ? filters.entityId : undefined,
    actorId: filters.actorId,
    automated: filters.automated,
    fromDate: filters.fromDate,
    tillDate: filters.tillDate,
  };
}

export function auditLogOptions(filters: AuditLogFilters) {
  return {
    ...getAllAuditLogEntriesOptions({ query: auditLogQuery(filters) }),
    staleTime: 0,
    retry: false,
  };
}

export function useAuditLog(filters: AuditLogFilters, enabled = true) {
  return useQuery({ ...auditLogOptions(filters), enabled, placeholderData: keepPreviousData });
}

export function auditLogEntriesOptions(entityType: AuditLogEntityType, entityId: number) {
  return {
    ...getAllAuditLogEntriesOptions({
      query: {
        entityType: [entityType],
        entityId: String(entityId),
        take: ENTITY_HISTORY_SIZE,
        skip: 0,
      },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function useAuditLogEntries(
  entityType: AuditLogEntityType,
  entityId: number,
  enabled = true,
) {
  return useQuery({ ...auditLogEntriesOptions(entityType, entityId), enabled });
}
