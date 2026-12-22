import { cn, Money } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  PurchaseHeatmap,
  PurchaseHeatmapBucket,
  PurchaseHeatmapGranularity,
  PurchaseHeatmapIntensity,
} from '../../hooks/heatmap.pure';

export interface PurchaseHeatmapStripProps {
  heatmap: PurchaseHeatmap;
  selected: ReadonlySet<number>;
  disabled?: boolean;
  actions?: ReactNode;
  onSelect: (ids: ReadonlySet<number>) => void;
}

const INTENSITY_CLASSES: Record<PurchaseHeatmapIntensity, string> = {
  1: 'bg-muted/40 border-border',
  2: 'bg-primary-soft/70 border-border',
  3: 'bg-primary-soft border-accent-text/40',
  4: 'bg-primary/15 border-accent-text/60',
};

function formatBucketLabel(
  key: string,
  granularity: PurchaseHeatmapGranularity,
  locale: string,
): string {
  if (granularity === 'month') {
    return new Intl.DateTimeFormat(locale, {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${key}-01T00:00:00.000Z`));
  }
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${key}T00:00:00.000Z`));
}

export function PurchaseHeatmapStrip({
  heatmap,
  selected,
  disabled = false,
  actions,
  onSelect,
}: PurchaseHeatmapStripProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'invoices.create.heatmap' });

  if (heatmap.buckets.length === 0) return null;

  function toggleBucket(bucket: PurchaseHeatmapBucket) {
    if (disabled) return;
    const next = new Set(selected);
    const allSelected = bucket.ids.every((id) => selected.has(id));
    for (const id of bucket.ids) {
      if (allSelected) next.delete(id);
      else next.add(id);
    }
    onSelect(next);
  }

  return (
    <div className="shrink-0 space-y-1.5" data-testid="purchase-heatmap">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {t(heatmap.granularity === 'month' ? 'hintMonth' : 'hintDay')}
        </p>
        {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
      </div>
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {heatmap.buckets.map((bucket) => {
          const selectedCount = bucket.ids.filter((id) => selected.has(id)).length;
          const allSelected = selectedCount === bucket.ids.length;
          const someSelected = selectedCount > 0 && !allSelected;
          return (
            <button
              aria-pressed={allSelected ? true : someSelected ? 'mixed' : false}
              className={cn(
                'flex shrink-0 cursor-pointer flex-col items-start rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
                INTENSITY_CLASSES[bucket.intensity],
                allSelected && 'border-accent-text ring-2 ring-accent-text/70',
                someSelected && 'border-accent-text/70 ring-1 ring-accent-text/50',
              )}
              data-bucket-key={bucket.key}
              data-intensity={bucket.intensity}
              disabled={disabled}
              key={bucket.key}
              onClick={() => toggleBucket(bucket)}
              type="button"
            >
              <span className="font-medium text-foreground">
                {formatBucketLabel(bucket.key, heatmap.granularity, i18n.language)}
              </span>
              <span className="flex items-center gap-2 tabular-nums">
                <span className="text-muted-foreground">{t('count', { count: bucket.count })}</span>
                <span className="font-semibold text-foreground">
                  <Money cents={bucket.totalCents} />
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
