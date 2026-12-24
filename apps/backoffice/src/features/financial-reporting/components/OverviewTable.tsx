import type { SellerPayoutTotal, TransferCategory } from '@sudosos/api';
import { Button, cn, Collapse, formatMoney, Money, Skeleton } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { accountName, formatInstantDay } from '../hooks/format.pure';
import {
  balanceCents,
  OVERVIEW_SECTIONS,
  type OverviewBalance,
  type OverviewRow,
  type OverviewRowKey,
  type OverviewTable as OverviewTableData,
  type SidedAmount,
} from '../hooks/overview.pure';
import {
  EXPANDABLE_ROWS,
  transfersLinkParams,
  type ExpandableRow,
  type FinancialReportingSearch,
} from '../hooks/search.pure';

export interface SellerPayoutsState {
  state: 'loading' | 'error' | 'loaded';
  totals: readonly SellerPayoutTotal[];
}

export interface OverviewTableProps {
  label: string;
  table?: OverviewTableData;
  search: FinancialReportingSearch;
  sellerPayouts: SellerPayoutsState;
  openingLabel: string;
  closingLabel: string;
  closingTitle: string;
  stripePeriodLabel?: string;
  trail: readonly BreadcrumbCrumb[];
  onToggleRow: (row: ExpandableRow) => void;
  onOpenStripePeriod: () => void;
  onRetrySellerPayouts: () => void;
}

const GRID =
  'grid grid-cols-[minmax(0,1fr)_6.5rem] items-center gap-x-3 px-4 sm:grid-cols-[minmax(0,1fr)_repeat(3,7.5rem)] sm:gap-x-6 sm:px-6';
const FOCUS_RING =
  'rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const SKELETON_ROWS = OVERVIEW_SECTIONS.map((rows) =>
  rows.map(({ key }): OverviewRow => ({ key, categories: [] })),
);

function isExpandable(key: OverviewRowKey): key is ExpandableRow {
  return (EXPANDABLE_ROWS as readonly string[]).includes(key);
}

function Amount({
  cents,
  loading = false,
  sideOnly = false,
  className,
}: {
  cents?: number;
  loading?: boolean;
  sideOnly?: boolean;
  className?: string;
}) {
  const { i18n } = useTranslation();
  return (
    <span className={cn('justify-end text-right', sideOnly ? 'hidden sm:flex' : 'flex')} role="cell">
      {loading ? (
        <Skeleton className="h-4 w-16" />
      ) : cents === undefined ? null : (
        <Money cents={cents} className={className} locale={i18n.language} />
      )}
    </span>
  );
}

function AmountCells({
  amounts,
  loading = false,
  className,
}: {
  amounts?: SidedAmount;
  loading?: boolean;
  className?: string;
}) {
  return (
    <>
      <Amount cents={amounts?.creditCents} className={className} loading={loading} sideOnly />
      <Amount cents={amounts?.debitCents} className={className} loading={loading} sideOnly />
      <Amount cents={amounts && balanceCents(amounts)} className={className} loading={loading} />
    </>
  );
}

function BalanceLine({
  label,
  caption,
  cents,
  loading = false,
  emphasis,
}: {
  label: string;
  caption?: string;
  cents?: number;
  loading?: boolean;
  emphasis: 'plain' | 'strong' | 'hero';
}) {
  const { i18n } = useTranslation();
  return (
    <div className={cn(GRID, emphasis === 'hero' ? 'min-h-14' : 'min-h-9')} role="row">
      <span
        className={cn(
          'flex flex-wrap items-baseline gap-x-2 sm:col-span-3',
          emphasis !== 'plain' && 'font-semibold',
        )}
        role="rowheader"
      >
        {label}
        {caption ? (
          <span className="text-xs font-normal text-muted-foreground">{caption}</span>
        ) : null}
      </span>
      <span className="flex justify-end" role="cell">
        {loading ? (
          <Skeleton className={emphasis === 'hero' ? 'h-7 w-28' : 'h-4 w-16'} />
        ) : cents === undefined ? null : (
          <Money
            cents={cents}
            className={cn(
              'whitespace-nowrap',
              emphasis === 'strong' && 'font-semibold',
              emphasis === 'hero' && 'text-xl font-bold tracking-tight sm:text-2xl',
            )}
            locale={i18n.language}
          />
        )}
      </span>
    </div>
  );
}

function BalanceBlock({
  title,
  caption,
  balance,
  showCorrection,
  loading,
  isClosing = false,
}: {
  title: string;
  caption: string;
  balance?: OverviewBalance;
  showCorrection: boolean;
  loading: boolean;
  isClosing?: boolean;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  const emphasis = isClosing ? 'hero' : 'strong';
  return (
    <div
      className="border-border py-1"
      data-testid={isClosing ? 'overview-closing' : 'overview-opening'}
      role="rowgroup"
    >
      {showCorrection ? (
        <>
          <BalanceLine caption={caption} emphasis="strong" label={title} />
          <BalanceLine
            cents={balance?.sudososCents}
            emphasis="plain"
            label={t('table.sudososBalance')}
            loading={loading}
          />
          <BalanceLine
            cents={balance?.correctionCents}
            emphasis="plain"
            label={t('table.stripeCorrection')}
            loading={loading}
          />
          <BalanceLine
            cents={balance?.cents}
            emphasis={emphasis}
            label={t('table.booksBalance')}
            loading={loading}
          />
        </>
      ) : (
        <BalanceLine
          caption={caption}
          cents={balance?.cents}
          emphasis={emphasis}
          label={title}
          loading={loading}
        />
      )}
    </div>
  );
}

function DetailRow({ name, amounts }: { name: ReactNode; amounts: SidedAmount }) {
  return (
    <div className={cn(GRID, 'min-h-8 text-muted-foreground')} role="row">
      <span className="pl-7" role="rowheader">
        {name}
      </span>
      <AmountCells amounts={amounts} className="text-muted-foreground" />
    </div>
  );
}

function MessageRow({ children }: { children: ReactNode }) {
  return (
    <div className="px-4 sm:px-6" role="row">
      <span className="flex min-h-8 flex-wrap items-center gap-2 pl-7 text-muted-foreground" role="cell">
        {children}
      </span>
    </div>
  );
}

export function OverviewTable({
  label,
  table,
  search,
  sellerPayouts,
  openingLabel,
  closingLabel,
  closingTitle,
  stripePeriodLabel,
  trail,
  onToggleRow,
  onOpenStripePeriod,
  onRetrySellerPayouts,
}: OverviewTableProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  const id = useId();
  const loading = table === undefined;

  function transfersLink(category: TransferCategory, name: ReactNode, organId?: number) {
    return (
      <Link
        className={cn(FOCUS_RING, 'underline decoration-border underline-offset-4 hover:decoration-current')}
        search={transfersLinkParams(search, category, organId) as never}
        state={breadcrumbLinkState(trail)}
        to={'/transactions-transfers' as never}
      >
        {name}
      </Link>
    );
  }

  function organRows(): ReactNode {
    if (sellerPayouts.state === 'error') {
      return (
        <MessageRow>
          {t('sellerPayouts.loadError')}
          <Button onClick={onRetrySellerPayouts} size="sm" variant="ghost">
            {t('actions.retry')}
          </Button>
        </MessageRow>
      );
    }
    if (sellerPayouts.state === 'loading') {
      return (
        <MessageRow>
          <Skeleton className="h-4 w-40" />
        </MessageRow>
      );
    }
    if (sellerPayouts.totals.length === 0) return <MessageRow>{t('sellerPayouts.empty')}</MessageRow>;
    return sellerPayouts.totals.map(({ organ, amountCents, reversals }) => (
      <DetailRow
        amounts={{ debitCents: amountCents }}
        key={organ.id}
        name={
          <span className="flex flex-wrap items-baseline gap-x-2">
            {transfersLink('sellerPayout', accountName(organ), organ.id)}
            {reversals.map(({ payoutId, amountCents: reversedCents, reversedAt }) => (
              <span className="text-xs text-warning" key={payoutId}>
                {t('sellerPayouts.reversed', {
                  amount: formatMoney(reversedCents, i18n.language),
                  day: formatInstantDay(reversedAt, i18n.language),
                })}
              </span>
            ))}
          </span>
        }
      />
    ));
  }

  function rowName(row: OverviewRow, panelId: string): ReactNode {
    const name = t(`rows.${row.key}`);
    const { key } = row;
    const [onlyCategory] = row.categories.length === 1 ? row.categories : [];
    const text = onlyCategory ? transfersLink(onlyCategory.category, name) : name;
    if (!isExpandable(key)) return <span className="pl-7">{text}</span>;
    const open = search.open.includes(key);
    const chevron = (
      <ChevronRight
        aria-hidden="true"
        className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')}
      />
    );
    const toggle = {
      'aria-controls': open ? panelId : undefined,
      'aria-expanded': open,
      disabled: loading,
      onClick: () => onToggleRow(key),
      type: 'button',
    } as const;
    return onlyCategory ? (
      <span className="flex items-center gap-1">
        <button
          {...toggle}
          aria-label={t('table.expand', { name })}
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
        >
          {chevron}
        </button>
        {text}
      </span>
    ) : (
      <button {...toggle} className={cn(FOCUS_RING, 'flex cursor-pointer items-center gap-1 text-left')}>
        <span className="grid size-6 shrink-0 place-items-center">{chevron}</span>
        {name}
      </button>
    );
  }

  function overviewRow(row: OverviewRow) {
    const panelId = `${id}-${row.key}`;
    return (
      <div key={row.key}>
        <div className={cn(GRID, 'min-h-9 hover:bg-muted/30')} data-testid={`overview-row-${row.key}`} role="row">
          <span className="flex flex-wrap items-center gap-x-3" role="rowheader">
            {rowName(row, panelId)}
            {row.key === 'stripe' ? (
              <span
                className={cn(
                  'flex flex-wrap items-center gap-x-2 pl-7',
                  stripePeriodLabel ? 'basis-full pb-1.5' : 'sm:pl-0',
                )}
              >
                <Button
                  className="h-7 px-2.5 text-xs"
                  disabled={loading}
                  onClick={onOpenStripePeriod}
                  size="sm"
                  variant="outline"
                >
                  {t('stripePeriod.button')}
                </Button>
                {stripePeriodLabel ? (
                  <span className="text-xs text-muted-foreground" data-testid="stripe-period-label">
                    {stripePeriodLabel}
                  </span>
                ) : null}
              </span>
            ) : null}
          </span>
          <AmountCells amounts={row} loading={loading} />
        </div>
        {isExpandable(row.key) && !loading ? (
          <Collapse id={panelId} open={search.open.includes(row.key)}>
            {row.key === 'sellerPayouts'
              ? organRows()
              : row.categories.map(({ category, ...amounts }) => (
                  <DetailRow
                    amounts={amounts}
                    key={category}
                    name={transfersLink(category, t(`categories.${category}`))}
                  />
                ))}
          </Collapse>
        ) : null}
      </div>
    );
  }

  const showCorrection = search.stripe !== undefined;
  return (
    <div
      aria-busy={loading || undefined}
      aria-label={label}
      className="divide-y divide-border text-sm"
      data-testid="overview-table"
      role="table"
    >
      <div role="rowgroup">
        <div className={cn(GRID, 'h-9 text-xs font-medium text-muted-foreground')} role="row">
          <span role="columnheader">{t('table.category')}</span>
          <span className="hidden text-right sm:block" role="columnheader">
            {t('table.credit')}
          </span>
          <span className="hidden text-right sm:block" role="columnheader">
            {t('table.debit')}
          </span>
          <span className="text-right" role="columnheader">
            {t('table.balance')}
          </span>
        </div>
      </div>
      <BalanceBlock
        balance={table?.opening}
        caption={openingLabel}
        loading={loading}
        showCorrection={showCorrection}
        title={t('table.opening')}
      />
      {(table?.sections ?? SKELETON_ROWS).map((rows) => (
        <div className="py-1" key={rows[0]!.key} role="rowgroup">
          {rows.map(overviewRow)}
        </div>
      ))}
      <div role="rowgroup">
        <div className={cn(GRID, 'min-h-10 font-semibold')} data-testid="overview-total" role="row">
          <span role="rowheader">{t('table.totalChange')}</span>
          <AmountCells amounts={table?.total} className="font-semibold" loading={loading} />
        </div>
      </div>
      <BalanceBlock
        balance={table?.closing}
        caption={closingLabel}
        isClosing
        loading={loading}
        showCorrection={showCorrection}
        title={closingTitle}
      />
    </div>
  );
}
