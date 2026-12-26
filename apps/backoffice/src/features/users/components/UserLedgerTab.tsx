import { LEDGER_PAGE_SIZE, useLedgerPage } from '@sudosos/api';
import {
  describePage,
  LedgerEntryDialog,
  LedgerList,
  LedgerListSkeleton,
  type LedgerEntry,
  type LedgerKey,
} from '@sudosos/ledger';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
} from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PaginationFooter } from '../../../lib/PaginationFooter';
import { monthToDateBounds } from '../hooks/users.pure';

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
  const { t } = useTranslation();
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
      <Card className="overflow-hidden">
        <CardHeader className="flex flex-col gap-3 border-b border-border/60 py-4 sm:flex-row sm:items-center sm:justify-between">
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
        <CardContent className="pt-4">
          {isPending ? (
            <LedgerListSkeleton alignToCard rows={5} />
          ) : isError ? (
            <Alert variant="destructive">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>{t('users.ledger.loadError')}</span>
                <Button onClick={() => void refetch()} size="sm" variant="outline">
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
              onOpen={(key) => setOpenKey(key)}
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
