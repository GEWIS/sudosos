import type { PosSale } from '@sudosos/api';
import { Button, Money, Skeleton, useToday } from '@sudosos/ui';
import { ArrowUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { newOnTop, saleTime } from '../hooks/sales-history.pure';
import type { SalesPanel } from '../hooks/useCheckout';

const SKELETON_ROWS = 6;

export interface SalesHistoryProps extends SalesPanel {
  guestId: number;
}

type SaleListProps = Pick<SalesHistoryProps, 'shows' | 'guestId'> & {
  today: number;
  sales: readonly PosSale[];
};

function SaleRow({
  sale,
  shows,
  today,
  guestId,
  isNew,
}: Omit<SaleListProps, 'sales'> & { sale: PosSale; isNew: boolean }) {
  const { t, i18n } = useTranslation();
  const { buyer, cashier } = sale;
  const buyerName = buyer.id === guestId ? t('checkout.sales.cardPayment') : buyer.name;
  return (
    <li
      className={
        isNew
          ? 'transition duration-200 ease-out motion-safe:starting:-translate-y-3 motion-safe:starting:opacity-0'
          : undefined
      }
      data-testid="sale"
    >
      <div className="rounded-[10px] border border-border bg-card px-3 py-2.5">
        <p className="flex items-baseline gap-2 text-sm">
          <time
            className="shrink-0 tabular-nums text-muted-foreground"
            data-proof-mask="compact"
            dateTime={sale.createdAt}
          >
            {saleTime(sale.createdAt, today, i18n.language)}
          </time>{' '}
          {shows === 'till-sales' ? (
            <span className="min-w-0 truncate font-semibold text-foreground">{buyerName}</span>
          ) : null}{' '}
          <Money
            cents={sale.totalCents}
            className="ml-auto shrink-0 font-bold tabular-nums text-foreground"
            locale={i18n.language}
          />
        </p>
        <p className="mt-0.5 text-[13px] leading-[18px] wrap-anywhere text-muted-foreground">
          <span className="text-foreground">
            {sale.products
              .map((product) => t('checkout.sales.product', { ...product }))
              .join(', ')}
          </span>{' '}
          {cashier ? <span>{t('checkout.sales.by', { cashier: cashier.name })}</span> : null}
        </p>
      </div>
    </li>
  );
}

function idsOf(sales: readonly PosSale[]): ReadonlySet<number> {
  return new Set(sales.map(({ id }) => id));
}

function SaleList({ sales, ...row }: SaleListProps) {
  const { shows } = row;
  const { t } = useTranslation();
  const listRef = useRef<HTMLUListElement>(null);
  const [firstIds] = useState(() => idsOf(sales));
  const [seenIds, setSeenIds] = useState<ReadonlySet<number> | null>(null);
  const newCount = seenIds === null ? 0 : newOnTop(sales, seenIds);

  if (sales.length === 0) {
    return <p className="pt-2 text-sm text-muted-foreground">{t('checkout.sales.none')}</p>;
  }
  return (
    <div className="relative min-h-0 flex-1">
      <ul
        aria-label={t(shows === 'buyer-sales' ? 'checkout.sales.buyer' : 'checkout.sales.till')}
        className="flex h-full flex-col gap-2 overflow-x-hidden overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        data-testid="sales"
        onScroll={({ currentTarget }) => {
          if (currentTarget.scrollTop <= 0) setSeenIds(null);
          else setSeenIds((seen) => seen ?? idsOf(sales));
        }}
        ref={listRef}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a long list scrolls, so the keyboard must be able to reach it
        tabIndex={0}
      >
        {sales.map((sale) => (
          <SaleRow isNew={!firstIds.has(sale.id)} key={sale.id} sale={sale} {...row} />
        ))}
      </ul>
      {newCount > 0 ? (
        <Button
          className="absolute top-1 left-1/2 h-11 -translate-x-1/2 touch-manipulation rounded-full px-5 text-base tabular-nums shadow-md transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
          onClick={() => listRef.current?.scrollTo({ top: 0 })}
        >
          <ArrowUp aria-hidden="true" className="size-5" />
          {t('checkout.sales.new', { count: newCount })}
        </Button>
      ) : null}
    </div>
  );
}

function LoadingSales() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-1 flex-col gap-2 overflow-hidden" role="status">
      <span className="sr-only">{t('checkout.sales.loading')}</span>
      {Array.from({ length: SKELETON_ROWS }, (_, index) => (
        <div
          className="flex flex-col gap-0.5 rounded-[10px] border border-border bg-card px-3 py-2.5"
          data-testid="sale-skeleton"
          key={index}
        >
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-[18px] w-2/3" />
        </div>
      ))}
    </div>
  );
}

export function SalesHistory({
  shows,
  sales,
  failed,
  live,
  updatedAt,
  guestId,
}: SalesHistoryProps) {
  const { t, i18n } = useTranslation();
  const today = useToday();
  return (
    <section className="flex min-h-0 flex-1 flex-col" data-testid="sales-history">
      <div className="mb-2.5 flex shrink-0 items-center justify-between gap-2">
        <h2 className="text-xs font-extrabold tracking-wider text-muted-foreground uppercase">
          {t(shows === 'buyer-sales' ? 'checkout.sales.buyer' : 'checkout.sales.till')}
        </h2>
        <p
          className="text-xs leading-5 font-semibold text-warning tabular-nums"
          data-proof-mask={sales && !live ? '' : undefined}
          role="status"
        >
          {sales && !live
            ? t('checkout.sales.notLive', {
                time: saleTime(new Date(updatedAt).toISOString(), today, i18n.language),
              })
            : null}
        </p>
      </div>
      {sales ? (
        <SaleList guestId={guestId} sales={sales} shows={shows} today={today} />
      ) : failed ? (
        <p className="pt-2 text-sm text-muted-foreground">{t('checkout.sales.failed')}</p>
      ) : (
        <LoadingSales />
      )}
    </section>
  );
}
