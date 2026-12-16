import { cn, Skeleton } from '@sudosos/ui';
import { useLedgerTranslation } from '../i18n';
import { ledgerRowInset } from './LedgerRow';

const columns = 'grid grid-cols-[minmax(0,1fr)_max-content] gap-x-3';
const sharedColumns = 'col-span-full grid grid-cols-subgrid';

const DAY_PATTERN = [3, 4, 2] as const;
const LABEL_WIDTHS = ['w-40', 'w-32', 'w-48', 'w-36'] as const;
const TIME_WIDTHS = ['w-20', 'w-24'] as const;

export interface LedgerListSkeletonProps {
  rows: number;
  grouped?: boolean;
  alignToCard?: boolean;
}

function dayChunks(rows: number): number[] {
  const chunks: number[] = [];
  for (let remaining = rows, i = 0; remaining > 0; i += 1) {
    const size = Math.min(DAY_PATTERN[i % DAY_PATTERN.length]!, remaining);
    chunks.push(size);
    remaining -= size;
  }
  return chunks;
}

function SkeletonRow({ index }: { index: number }) {
  return (
    <li className="col-span-full grid grid-cols-subgrid last:border-b last:border-transparent">
      <div
        className={cn(
          'col-span-full grid h-16 w-full grid-cols-subgrid items-center gap-x-3 py-1 text-[0.9375rem]',
          ledgerRowInset,
        )}
      >
        <div className="min-w-0">
          <div className="flex h-[1lh] items-center font-medium leading-snug">
            <Skeleton className={cn('h-3.5 max-w-full', LABEL_WIDTHS[index % LABEL_WIDTHS.length])} />
          </div>
          <div className="mt-0.5 flex h-[1lh] items-center text-xs leading-snug">
            <Skeleton className={cn('h-3 max-w-full', TIME_WIDTHS[index % TIME_WIDTHS.length])} />
          </div>
        </div>
        <Skeleton className="h-4 w-16 justify-self-end" />
      </div>
    </li>
  );
}

export function LedgerListSkeleton({ rows, grouped = true, alignToCard }: LedgerListSkeletonProps) {
  const t = useLedgerTranslation();
  const listColumns = cn(columns, alignToCard && '-mx-3');
  const status = (
    <span role="status" className="sr-only">
      {t('loading')}
    </span>
  );

  if (!grouped) {
    return (
      <>
        {status}
        <div aria-hidden="true" className={listColumns} data-ledger-list="">
          <ul className={`${sharedColumns} divide-y divide-border`}>
            {Array.from({ length: rows }, (_, index) => (
              <SkeletonRow key={index} index={index} />
            ))}
          </ul>
        </div>
      </>
    );
  }

  const chunks = dayChunks(rows);
  return (
    <>
      {status}
      <div aria-hidden="true" className={`${listColumns} gap-y-4`} data-ledger-list="">
        {chunks.map((size, group) => {
          const start = chunks.slice(0, group).reduce((sum, n) => sum + n, 0);
          return (
            <section
              key={group}
              className={`${sharedColumns} gap-y-1 border-t border-border pt-4 first:border-t-0 first:pt-0`}
            >
              <div className={cn('col-span-full flex h-[1lh] items-center text-sm leading-snug', ledgerRowInset)}>
                <Skeleton className="h-3.5 w-28" />
              </div>
              <ul className={`${sharedColumns} divide-y divide-border`}>
                {Array.from({ length: size }, (_, index) => (
                  <SkeletonRow key={index} index={start + index} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
