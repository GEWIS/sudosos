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
  CardFooter,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
} from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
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
  const totalPages = Math.max(1, Math.ceil(totalCount / LEDGER_PAGE_SIZE));
  const selectedEntry = openKey
    ? entries.find(
        (candidate): candidate is LedgerEntry =>
          candidate.key === openKey && candidate.kind !== 'unreadable',
      )
    : undefined;

  return (
    <>
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>{t('users.ledger.title')}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={t('users.ledger.monthLabel')}
              className="w-auto"
              onChange={(event) => onChangeMonth(event.target.value)}
              type="month"
              value={month}
            />
            {month !== '' ? (
              <Button onClick={() => onChangeMonth('')} size="sm" variant="outline">
                {t('users.ledger.monthAll')}
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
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
              entries={entries}
              label={t('users.ledger.title')}
              onOpen={(key) => setOpenKey(key)}
            />
          )}
        </CardContent>
        {data && (entries.length > 0 || page > 1) ? (
          <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="text-sm text-muted-foreground">
              {t('users.ledger.pageSummary', { page, totalPages })}
            </p>
            <div className="flex items-center gap-2">
              <Button
                disabled={page <= 1}
                onClick={() => onChangePage(page - 1)}
                size="sm"
                variant="outline"
              >
                {t('users.actions.previous')}
              </Button>
              <Button
                disabled={page >= totalPages}
                onClick={() => onChangePage(page + 1)}
                size="sm"
                variant="outline"
              >
                {t('users.actions.next')}
              </Button>
            </div>
          </CardFooter>
        ) : null}
      </Card>
      <LedgerEntryDialog
        accountId={userId}
        entry={selectedEntry}
        entryKey={openKey}
        onClose={() => setOpenKey(undefined)}
        onOpenEntry={(key) => setOpenKey(key)}
      />
    </>
  );
}
