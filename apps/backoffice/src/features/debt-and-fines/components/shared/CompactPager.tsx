import { Button } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export interface CompactPagerProps {
  label: string;
  page: number;
  totalPages: number;
  totalCount: number;
  onPageChange: (page: number) => void;
}

export function CompactPager({
  label,
  page,
  totalPages,
  totalCount,
  onPageChange,
}: CompactPagerProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.common.pagination' });
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-6 py-3">
      <p className="text-sm tabular-nums text-muted-foreground">
        {t('summary', { page, totalPages, count: totalCount })}
      </p>
      <nav aria-label={label} className="flex gap-1.5">
        <Button
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          size="sm"
          type="button"
          variant="outline"
        >
          {t('previous')}
        </Button>
        <Button
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          size="sm"
          type="button"
          variant="outline"
        >
          {t('next')}
        </Button>
      </nav>
    </div>
  );
}
