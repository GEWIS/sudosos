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

const SELECTED_INTENSITY_CLASSES: Record<PurchaseHeatmapIntensity, string> = {
  1: 'border-border bg-muted/50 text-foreground hover:bg-muted/80',
  2: 'border-border bg-muted/75 text-foreground hover:bg-muted',
  3: 'border-border bg-primary-soft/50 text-foreground hover:bg-primary-soft/70',
  4: 'border-border bg-primary-soft/80 text-foreground hover:bg-primary-soft',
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
    <div className="shrink-0 space-y-2" data-testid="purchase-heatmap">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {t(heatmap.granularity === 'month' ? 'hintMonth' : 'hintDay')}
        </p>
        {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {heatmap.buckets.map((bucket) => {
          const selectedCount = bucket.ids.filter((id) => selected.has(id)).length;
          const allSelected = selectedCount === bucket.ids.length;
          const someSelected = selectedCount > 0 && !allSelected;
          const label = formatBucketLabel(bucket.key, heatmap.granularity, i18n.language);
          const countLabel = t('count', { count: bucket.count });
          return (
            <button
              aria-pressed={allSelected ? true : someSelected ? 'mixed' : false}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
                allSelected
                  ? SELECTED_INTENSITY_CLASSES[bucket.intensity]
                  : someSelected
                    ? 'border-dashed border-border bg-muted/40 text-foreground hover:bg-muted/60'
                    : 'border-dashed border-border/60 bg-transparent text-muted-foreground line-through hover:bg-muted/30',
              )}
              data-bucket-key={bucket.key}
              data-intensity={bucket.intensity}
              disabled={disabled}
              key={bucket.key}
              onClick={() => toggleBucket(bucket)}
              title={countLabel}
              type="button"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'size-1.5 shrink-0 rounded-full',
                  allSelected
                    ? 'bg-foreground/60'
                    : someSelected
                      ? 'bg-muted-foreground/70'
                      : 'border border-muted-foreground/40 bg-transparent',
                )}
              />
              <span className="font-medium">{label}</span>
              <span aria-hidden="true" className="text-muted-foreground">
                {'\u00B7'}
              </span>
              <span className="tabular-nums">
                <Money cents={bucket.totalCents} />
              </span>
              <span className="sr-only">{`, ${countLabel}`}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
