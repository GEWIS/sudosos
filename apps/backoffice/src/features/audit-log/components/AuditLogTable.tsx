import type { AuditLogEntryResponse } from '@sudosos/api';
import { Badge, Button, cn, Collapse, Skeleton } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { Fragment, useId, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { formatDateTime } from '../../../lib/format.pure';
import { AMSTERDAM_TIME_ZONE } from '../../../lib/period.pure';
import { isRemovedAccount, shortEntityId, type PageLink } from '../hooks/entry.pure';
import type { AuditKind } from '../hooks/kinds.pure';
import { AuditChangeList } from './AuditChangeList';

const SKELETON_ROWS = Array.from({ length: 8 }, (_, index) => index);
const COLUMNS = ['time', 'who', 'what', 'object'] as const;
const COLUMN_CLASS: Record<(typeof COLUMNS)[number], string> = {
  time: 'w-52 max-sm:hidden',
  who: 'w-[25%] max-sm:hidden',
  what: 'max-sm:w-full max-sm:max-w-0',
  object: 'w-32 sm:w-[24%]',
};
const CELL_CLASS = 'h-16 px-4 align-middle sm:h-12';
const ROW_BORDER = '[&>td]:border-b [&>td]:border-border';
const INTERACTIVE_SELECTOR = 'a, button';

export interface AuditLogTableProps {
  entries: readonly AuditLogEntryResponse[];
  open: readonly number[];
  trail: readonly BreadcrumbCrumb[];
  linkToActor: (entry: AuditLogEntryResponse) => PageLink | undefined;
  linkToObject: (entry: AuditLogEntryResponse) => PageLink | undefined;
  onToggle: (entryId: number) => void;
  onShowObject: (kind: AuditKind, entityId: string) => void;
  onShowPerson: (person: { id: number; label: string }) => void;
}

function TableFrame({ children, busy }: { children: ReactNode; busy?: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'audit-log' });
  return (
    <table aria-busy={busy} className="w-full border-separate border-spacing-0 text-sm sm:table-fixed">
      <caption className="sr-only">{t('table.caption')}</caption>
      <thead className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--color-border)]">
        <tr>
          {COLUMNS.map((column) => (
            <th
              className={cn(
                'h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground',
                COLUMN_CLASS[column],
              )}
              key={column}
              scope="col"
            >
              {t(`table.${column}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

export function AuditLogTableSkeleton() {
  return (
    <TableFrame busy>
      {SKELETON_ROWS.map((row) => (
        <tr className={ROW_BORDER} data-testid="audit-log-row" key={row}>
          {COLUMNS.map((column) => (
            <td className={cn(CELL_CLASS, COLUMN_CLASS[column])} key={column}>
              <Skeleton className="h-5 w-full max-w-36" />
            </td>
          ))}
        </tr>
      ))}
    </TableFrame>
  );
}

function PageAnchor({
  link,
  trail,
  title,
  className,
  children,
}: {
  link: PageLink | undefined;
  trail: readonly BreadcrumbCrumb[];
  title: string;
  className: string;
  children: ReactNode;
}) {
  if (!link) {
    return (
      <span className={className} title={title}>
        {children}
      </span>
    );
  }
  return (
    <Link
      className={cn(
        'rounded-sm text-accent-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        className,
      )}
      params={link.params as never}
      state={breadcrumbLinkState(trail)}
      title={title}
      to={link.to as never}
    >
      {children}
    </Link>
  );
}

function actorMark(entry: AuditLogEntryResponse): 'automatic' | 'removed' | 'integration' | undefined {
  if (entry.systemActor) return 'automatic';
  if (entry.actor?.type === 'INTEGRATION') return 'integration';
  return isRemovedAccount(entry) ? 'removed' : undefined;
}

function EntryRows({
  entry,
  isOpen,
  trail,
  linkToActor,
  linkToObject,
  onToggle,
  onShowObject,
  onShowPerson,
}: Omit<AuditLogTableProps, 'entries' | 'open'> & {
  entry: AuditLogEntryResponse;
  isOpen: boolean;
}) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'audit-log' });
  const detailsId = useId();
  const { actor, action, entityId, entityType, systemActor } = entry;
  const what = t(`events.${action}`, { defaultValue: action });
  const kind = t(`kinds.${entityType}`, { defaultValue: entityType });
  const who = systemActor
    ? t(`systemActors.${systemActor}`, { defaultValue: entry.actorName })
    : entry.actorName;
  const markKey = actorMark(entry);
  const mark = markKey && t(`entry.${markKey}`);
  const objectNumber =
    entityId !== undefined && entityType === 'ServerSetting'
      ? t(`changes.fields.${entityId}`, { defaultValue: entityId })
      : entityId && shortEntityId(entityId);
  const time = (
    <time className="tabular-nums" dateTime={entry.createdAt}>
      {formatDateTime(entry.createdAt, i18n.language, AMSTERDAM_TIME_ZONE)}
    </time>
  );

  function toggleFromRow(event: MouseEvent<HTMLTableRowElement>) {
    if (event.target instanceof Element && event.target.closest(INTERACTIVE_SELECTOR)) return;
    if (window.getSelection()?.toString()) return;
    onToggle(entry.id);
  }

  return (
    <Fragment>
      <tr
        className={cn(
          'cursor-pointer transition-colors duration-100 hover:bg-muted/45 motion-reduce:transition-none',
          isOpen ? 'bg-muted/40' : ROW_BORDER,
        )}
        data-testid="audit-log-row"
        onClick={toggleFromRow}
      >
        <td className={cn(CELL_CLASS, COLUMN_CLASS.time, 'whitespace-nowrap')}>{time}</td>
        <td className={cn(CELL_CLASS, COLUMN_CLASS.who)}>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2">
            <PageAnchor className="max-w-full truncate" link={linkToActor(entry)} title={who} trail={trail}>
              {who}
            </PageAnchor>
            {mark ? (
              <Badge className="shrink-0 px-2 py-0 text-[11px] leading-4" variant="neutral">
                {mark}
              </Badge>
            ) : null}
          </span>
        </td>
        <td className={cn(CELL_CLASS, COLUMN_CLASS.what)}>
          <button
            aria-controls={isOpen ? detailsId : undefined}
            aria-expanded={isOpen}
            className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-sm text-left font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            onClick={() => onToggle(entry.id)}
            type="button"
          >
            <ChevronRight
              aria-hidden="true"
              className={cn(
                'size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
                isOpen && 'rotate-90',
              )}
            />
            <span className="line-clamp-2 min-w-0">{what}</span>
          </button>
          <span className="flex flex-col pl-6 text-xs text-muted-foreground sm:hidden">
            <span className="truncate">{mark ? `${who} · ${mark}` : who}</span>
            <span className="truncate">{time}</span>
          </span>
        </td>
        <td className={cn(CELL_CLASS, COLUMN_CLASS.object)}>
          <PageAnchor
            className="line-clamp-2 break-words max-sm:line-clamp-3"
            link={linkToObject(entry)}
            title={entityId === undefined ? kind : `${kind} ${entityId}`}
            trail={trail}
          >
            {objectNumber ? (
              entityType === 'ServerSetting' ? (
                `${kind} ${objectNumber}`
              ) : (
                <>
                  {kind} <span data-proof-mask="compact">{objectNumber}</span>
                </>
              )
            ) : (
              kind
            )}
          </PageAnchor>
        </td>
      </tr>
      <tr
        aria-hidden={!isOpen || undefined}
        className={isOpen ? cn('bg-muted/20', ROW_BORDER) : undefined}
      >
        <td className="p-0" colSpan={COLUMNS.length}>
          <Collapse className="flex flex-col gap-4 p-4" id={detailsId} open={isOpen}>
            <AuditChangeList changes={entry.changes} />
            <div className="flex flex-wrap gap-2">
              {entityId !== undefined ? (
                <Button
                  onClick={() => onShowObject(entityType, entityId)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {t('entry.allOfObject')}
                </Button>
              ) : null}
              {actor ? (
                <Button
                  onClick={() => onShowPerson({ id: actor.id, label: entry.actorName })}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {t(markKey === 'integration' ? 'entry.allOfIntegration' : 'entry.allOfPerson')}
                </Button>
              ) : null}
            </div>
          </Collapse>
        </td>
      </tr>
    </Fragment>
  );
}

export function AuditLogTable({ entries, open, ...rowProps }: AuditLogTableProps) {
  return (
    <TableFrame>
      {entries.map((entry) => (
        <EntryRows entry={entry} isOpen={open.includes(entry.id)} key={entry.id} {...rowProps} />
      ))}
    </TableFrame>
  );
}
