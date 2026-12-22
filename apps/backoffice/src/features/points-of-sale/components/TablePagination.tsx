import { Button, Skeleton } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export interface TablePaginationProps {
  page: number;
  pageSize: number;
  totalCount: number;
  loaded: boolean;
  onPageChange: (page: number) => void;
  children?: ReactNode;
}

export function TablePagination({
  page,
  pageSize,
  totalCount,
  loaded,
  onPageChange,
  children,
}: TablePaginationProps) {
  const { t } = useTranslation();
  const pages = Math.max(1, Math.ceil(totalCount / pageSize));
  const from = Math.min(totalCount, (page - 1) * pageSize + 1);
  const to = Math.min(totalCount, page * pageSize);

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-3">
      <div className="flex flex-wrap items-center gap-4">
        {loaded ? (
          <p className="text-sm tabular-nums text-muted-foreground">
            {t('points-of-sale.pagination.summary', { from, to, total: totalCount })}
          </p>
        ) : (
          <Skeleton className="h-5 w-40" />
        )}
        {children}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm tabular-nums text-muted-foreground">
          {t('points-of-sale.pagination.pageOf', { page, pages })}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            disabled={!loaded || page <= 1}
            onClick={() => onPageChange(Math.min(pages, page - 1))}
            size="sm"
            variant="outline"
          >
            {t('points-of-sale.actions.previous')}
          </Button>
          <Button
            disabled={!loaded || page >= pages}
            onClick={() => onPageChange(page + 1)}
            size="sm"
            variant="outline"
          >
            {t('points-of-sale.actions.next')}
          </Button>
        </div>
      </div>
    </div>
  );
}
