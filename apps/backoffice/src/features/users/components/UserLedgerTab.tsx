import { LEDGER_PAGE_SIZE, useLedgerPage } from '@sudosos/api';
import {
  describePage,
  LedgerEntryDialog,
  LedgerList,
  LedgerListSkeleton,
  type LedgerEntry,
  type LedgerKey,
  type UnreadableEntry,
} from '@sudosos/ledger';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  cn,
  EmptyState,
  Input,
} from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PaginationFooter } from '../../../lib/PaginationFooter';
import { monthToDateBounds } from '../hooks/users.pure';

export interface UserLedgerCardProps {
  state: 'loading' | 'error' | 'loaded';
  entries: Array<LedgerEntry | UnreadableEntry>;
  totalCount: number;
  month: string;
  page: number;
  onChangeMonth: (month: string) => void;
  onChangePage: (page: number) => void;
  onRetry: () => void;
  onOpen: (key: LedgerKey) => void;
}

export function UserLedgerCard({
  state,
  entries,
  totalCount,
  month,
  page,
  onChangeMonth,
  onChangePage,
  onRetry,
  onOpen,
}: UserLedgerCardProps) {
  const { t } = useTranslation();

  return (
    <Card
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      data-testid="user-ledger-card"
    >
      <CardHeader className="flex shrink-0 flex-col gap-3 border-b border-border/60 py-4 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle>{t('users.ledger.title')}</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label={t('users.ledger.monthLabel')}
            className="h-9 w-auto tabular-nums"
            onChange={(event) => onChangeMonth(event.target.value)}
            type="month"
            value={month}
          />
          {month !== '' ? (
            <Button className="h-9" onClick={() => onChangeMonth('')} size="sm" variant="outline">
              {t('users.ledger.monthAll')}
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent
        className={cn(
          'min-h-0 flex-1 overscroll-contain pt-4',
          state === 'loading' ? 'overflow-hidden' : 'overflow-y-auto',
        )}
        data-testid="user-ledger-scroll"
      >
        {state === 'loading' ? (
          <LedgerListSkeleton alignToCard rows={5} />
        ) : state === 'error' ? (
          <Alert variant="destructive">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{t('users.ledger.loadError')}</span>
              <Button onClick={onRetry} size="sm" variant="outline">
                {t('users.actions.retry')}
              </Button>
            </div>
          </Alert>
        ) : entries.length === 0 ? (
          <EmptyState
            className="border-0 bg-transparent px-0 py-6"
            title={t('users.ledger.empty')}
          />
        ) : (
          <LedgerList
            alignToCard
            audience="staff"
            entries={entries}
            label={t('users.ledger.title')}
            onOpen={onOpen}
          />
        )}
      </CardContent>
      <PaginationFooter
        onPageChange={onChangePage}
        page={page}
        pageSize={LEDGER_PAGE_SIZE}
        state={state}
        totalCount={totalCount}
      />
    </Card>
  );
}

export interface UserLedgerTabProps {
  userId: number;
  month: string;
  page: number;
  onChangeMonth: (month: string) => void;
  onChangePage: (page: number) => void;
}

export function UserLedgerTab({
  userId,
  month,
  page,
  onChangeMonth,
  onChangePage,
}: UserLedgerTabProps) {
  const [openKey, setOpenKey] = useState<LedgerKey | undefined>(undefined);
  const bounds = monthToDateBounds(month);
  const { data, isPending, isError, refetch } = useLedgerPage(userId, { page, ...bounds });

  const entries = data ? describePage(data.records, userId) : [];
  const totalCount = data?._pagination.count ?? 0;
  const state = isPending ? 'loading' : isError ? 'error' : 'loaded';
  const selectedEntry = openKey
    ? entries.find(
        (candidate): candidate is LedgerEntry =>
          candidate.key === openKey && candidate.kind !== 'unreadable',
      )
    : undefined;

  return (
    <>
      <UserLedgerCard
        entries={entries}
        month={month}
        onChangeMonth={onChangeMonth}
        onChangePage={onChangePage}
        onOpen={(key) => setOpenKey(key)}
        onRetry={() => void refetch()}
        page={page}
        state={state}
        totalCount={totalCount}
      />
      <LedgerEntryDialog
        accountId={userId}
        audience="staff"
        entry={selectedEntry}
        entryKey={openKey}
        onClose={() => setOpenKey(undefined)}
        onOpenEntry={(key) => setOpenKey(key)}
      />
    </>
  );
}
