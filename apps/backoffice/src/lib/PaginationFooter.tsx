import {
  Button,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from '@sudosos/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { buildPaginationItems } from './pagination.pure';
import { offeredPageSizes, parseTablePageSize, type TablePageSize } from './table-search.pure';

export interface PaginationFooterProps {
  state: 'loading' | 'error' | 'loaded';
  page: number;
  totalCount: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: TablePageSize) => void;
  'data-testid'?: string;
}

export function PaginationFooter({
  state,
  page,
  totalCount,
  pageSize,
  onPageChange,
  onPageSizeChange,
  'data-testid': testId,
}: PaginationFooterProps) {
  const { t } = useTranslation();
  const id = useId();
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const shownPage = Math.min(page, totalPages);

  return (
    <div
      className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-6 py-3"
      data-testid={testId}
    >
      <div className="flex flex-wrap items-center gap-4">
        {state === 'loading' ? (
          <Skeleton className="h-5 w-48" />
        ) : (
          <p className="text-sm tabular-nums text-muted-foreground">
            {state === 'loaded'
              ? t('table.pageSummary', { page: shownPage, totalPages, count: totalCount })
              : null}
          </p>
        )}
        {onPageSizeChange ? (
          <div className="flex items-center gap-2">
            <Label
              className="text-sm font-normal whitespace-nowrap text-muted-foreground"
              htmlFor={`${id}-page-size`}
              id={`${id}-page-size-label`}
            >
              {t('table.pageSize')}
            </Label>
            <Select
              onValueChange={(value) => onPageSizeChange(parseTablePageSize(value))}
              value={String(pageSize)}
            >
              <SelectTrigger
                aria-labelledby={`${id}-page-size-label`}
                className="h-8 w-[4.5rem] tabular-nums"
                id={`${id}-page-size`}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {offeredPageSizes(pageSize).map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </div>
      <nav aria-label={t('table.navigation')} className="flex flex-wrap items-center gap-1.5">
        <Button
          className="tabular-nums hover:shadow-xs"
          disabled={state !== 'loaded' || shownPage <= 1}
          onClick={() => onPageChange(shownPage - 1)}
          size="sm"
          type="button"
          variant="outline"
        >
          {t('table.previous')}
        </Button>
        {state === 'loaded' && totalPages > 1
          ? buildPaginationItems(shownPage, totalPages).map((item, index) =>
              item === 'ellipsis' ? (
                <span
                  aria-hidden="true"
                  className="px-1.5 text-sm text-muted-foreground"
                  key={`ellipsis-${index}`}
                >
                  ...
                </span>
              ) : (
                <Button
                  aria-current={item === shownPage ? 'page' : undefined}
                  aria-label={t('table.goToPage', { page: item })}
                  className="min-w-8 px-2 tabular-nums hover:shadow-xs"
                  key={item}
                  onClick={() => {
                    if (item !== shownPage) onPageChange(item);
                  }}
                  size="sm"
                  type="button"
                  variant={item === shownPage ? 'primary' : 'outline'}
                >
                  {item}
                </Button>
              ),
            )
          : null}
        <Button
          className="tabular-nums hover:shadow-xs"
          disabled={state !== 'loaded' || shownPage >= totalPages}
          onClick={() => onPageChange(shownPage + 1)}
          size="sm"
          type="button"
          variant="outline"
        >
          {t('table.next')}
        </Button>
      </nav>
    </div>
  );
}
