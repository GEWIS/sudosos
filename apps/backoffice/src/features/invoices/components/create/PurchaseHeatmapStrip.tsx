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
  1: 'border-accent-text bg-primary-soft/50 text-foreground hover:bg-primary-soft/65',
  2: 'border-accent-text bg-primary-soft/65 text-foreground hover:bg-primary-soft/80',
  3: 'border-accent-text bg-primary-soft/85 text-foreground hover:bg-primary-soft',
  4: 'border-accent-text bg-primary-soft text-foreground hover:bg-primary-soft',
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
      <div className="grid max-h-48 grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2 overflow-y-auto pr-1">
        {heatmap.buckets.map((bucket) => {
          const selectedCount = bucket.ids.filter((id) => selected.has(id)).length;
          const allSelected = selectedCount === bucket.ids.length;
          const someSelected = selectedCount > 0 && !allSelected;
          const label = formatBucketLabel(bucket.key, heatmap.granularity, i18n.language);
          return (
            <button
              aria-pressed={allSelected ? true : someSelected ? 'mixed' : false}
              className={cn(
                'flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
                allSelected
                  ? SELECTED_INTENSITY_CLASSES[bucket.intensity]
                  : someSelected
                    ? 'border-dashed border-accent-text/60 bg-primary-soft/30 text-foreground hover:bg-primary-soft/50'
                    : 'border-border bg-card text-foreground hover:bg-muted/50',
              )}
              data-bucket-key={bucket.key}
              data-intensity={bucket.intensity}
              disabled={disabled}
              key={bucket.key}
              onClick={() => toggleBucket(bucket)}
              type="button"
            >
              <span className="font-semibold text-foreground">{label}</span>
              <span className="flex w-full items-center justify-between gap-2 tabular-nums">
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
