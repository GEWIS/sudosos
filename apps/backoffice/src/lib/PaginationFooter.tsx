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
import { buildPaginationItems } from './pagination.pure';

export interface PaginationFooterLabels {
  summary: string;
  pageSize: string;
  navigation: string;
  previous: string;
  next: string;
  goToPage: (page: number) => string;
}

export interface PaginationFooterProps<TSize extends number> {
  state: 'loading' | 'error' | 'loaded';
  page: number;
  totalPages: number;
  pageSize: TSize;
  pageSizes: readonly TSize[];
  labels: PaginationFooterLabels;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: TSize) => void;
  'data-testid'?: string;
}

export function PaginationFooter<TSize extends number>({
  state,
  page,
  totalPages,
  pageSize,
  pageSizes,
  labels,
  onPageChange,
  onPageSizeChange,
  'data-testid': testId,
}: PaginationFooterProps<TSize>) {
  const id = useId();

  return (
    <div
      className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-6 py-3"
      data-testid={testId}
    >
      <div className="flex flex-wrap items-center gap-4">
        {state === 'loading' ? (
          <Skeleton className="h-5 w-48" />
        ) : (
          <p className="text-sm tabular-nums text-muted-foreground">{labels.summary}</p>
        )}
        <div className="flex items-center gap-2">
          <Label
            className="text-sm font-normal whitespace-nowrap text-muted-foreground"
            htmlFor={`${id}-page-size`}
            id={`${id}-page-size-label`}
          >
            {labels.pageSize}
          </Label>
          <Select
            onValueChange={(value) => onPageSizeChange(Number(value) as TSize)}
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
              {pageSizes.map((size) => (
                <SelectItem key={size} value={String(size)}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <nav aria-label={labels.navigation} className="flex flex-wrap items-center gap-1.5">
        <Button
          className="tabular-nums hover:shadow-xs"
          disabled={state !== 'loaded' || page <= 1}
          onClick={() => onPageChange(page - 1)}
          size="sm"
          type="button"
          variant="outline"
        >
          {labels.previous}
        </Button>
        {state === 'loaded' && totalPages > 1
          ? buildPaginationItems(page, totalPages).map((item, index) =>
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
                  aria-current={item === page ? 'page' : undefined}
                  aria-label={labels.goToPage(item)}
                  className="min-w-8 px-2 tabular-nums hover:shadow-xs"
                  key={item}
                  onClick={() => {
                    if (item !== page) onPageChange(item);
                  }}
                  size="sm"
                  type="button"
                  variant={item === page ? 'primary' : 'outline'}
                >
                  {item}
                </Button>
              ),
            )
          : null}
        <Button
          className="tabular-nums hover:shadow-xs"
          disabled={state !== 'loaded' || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          size="sm"
          type="button"
          variant="outline"
        >
          {labels.next}
        </Button>
      </nav>
    </div>
  );
}
