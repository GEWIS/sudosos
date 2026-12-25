import type { useBuyerSearch, UserSearchResponse } from '@sudosos/api';
import { Button, cn, Skeleton, useNow } from '@sudosos/ui';
import { ChevronLeft, Search } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { fullName, mayBuy, recencyTier, saleAge, type RecencyTier } from '../hooks/buyers.pure';
import type { Checkout } from '../hooks/useCheckout';
import { AgeMark } from './AgeMark';
import { focusWhileOpen } from './focus-while-open';

const SKELETON_ROWS = 8;
const MAX_SEARCH_LENGTH = 100;

const RECENCY_PILL: Record<RecencyTier, string> = {
  hot: 'rounded-full bg-primary px-3 py-1 text-xs font-extrabold text-primary-foreground',
  warm: 'rounded-full border border-warning/35 bg-warning/5 px-3 py-1 text-xs font-bold text-warning',
  today: 'rounded-full bg-muted px-3 py-1 text-xs font-semibold text-foreground',
  old: 'text-xs font-semibold text-muted-foreground',
};

export interface BuyerPickerProps extends ReturnType<typeof useBuyerSearch> {
  search: string;
  onSearch: (search: string) => void;
  onPick: Checkout['pickBuyer'];
  onClose: () => void;
  selfService?: boolean;
  isChargingOther?: boolean;
}

function BuyerName({ buyer }: { buyer: UserSearchResponse }) {
  const { firstName, lastName, nickname } = buyer;
  if (!nickname) return <>{fullName(buyer)}</>;
  return (
    <>
      {firstName ? `${firstName} ` : null}
      <span className="font-medium text-muted-foreground">{`"${nickname}"`}</span>
      {lastName ? ` ${lastName}` : null}
    </>
  );
}

function BuyerRow({
  buyer,
  now,
  onPick,
  selfService,
}: {
  buyer: UserSearchResponse;
  now: number;
  onPick: (buyer: UserSearchResponse) => void;
  selfService: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { memberId, ofAge } = buyer;
  const latestTransaction = selfService ? undefined : buyer.latestTransaction;
  const isAllowed = mayBuy(buyer);
  const tier = latestTransaction ? recencyTier(latestTransaction.createdAt, now) : null;
  return (
    <button
      aria-disabled={!isAllowed}
      className={cn(
        'flex min-h-[72px] w-full cursor-pointer touch-manipulation items-center gap-4 rounded-xl border border-border bg-card px-[18px] py-3 text-left transition-transform duration-100 select-none hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.98] motion-reduce:active:scale-100',
        isAllowed &&
          tier === 'hot' &&
          'border-primary/35 border-l-4 border-l-primary bg-primary/5 hover:bg-primary/10',
        !isAllowed &&
          'cursor-not-allowed bg-muted text-muted-foreground hover:bg-muted active:scale-100',
      )}
      data-testid="buyer-row"
      onClick={() => {
        if (isAllowed) onPick(buyer);
      }}
      type="button"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 flex-nowrap items-center gap-2 overflow-hidden">
          <span className="min-w-0 truncate text-[15.5px] font-bold" data-testid="buyer-name">
            <BuyerName buyer={buyer} />
          </span>{' '}
          {memberId === undefined ? null : (
            <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
              {memberId}
            </span>
          )}{' '}
          {selfService || ofAge ? null : <AgeMark />}
        </span>{' '}
        {!isAllowed ? (
          <span className="block truncate text-[13.5px] font-semibold text-destructive">
            {t('checkout.buyers.notAccepted')}
          </span>
        ) : latestTransaction ? (
          <span className="block truncate text-[13.5px] text-muted-foreground">
            <span>
              {latestTransaction.products
                .map((product) => t('checkout.sales.product', { ...product }))
                .join(', ')}
            </span>{' '}
            <span
              aria-hidden="true"
              className="mx-1 inline-block size-1 rounded-full bg-current align-middle opacity-50"
            />{' '}
            <span>
              {t('checkout.sales.by', { cashier: fullName(latestTransaction.createdBy) })}
            </span>
          </span>
        ) : null}
      </span>{' '}
      {latestTransaction && tier ? (
        <span className={cn('shrink-0 whitespace-nowrap', RECENCY_PILL[tier])}>
          <span data-proof-mask="compact">
            {saleAge(latestTransaction.createdAt, now, i18n.language)}
          </span>
        </span>
      ) : null}
    </button>
  );
}

function LoadingBuyers() {
  const { t } = useTranslation();
  return (
    <div
      className="flex flex-col gap-2.5 transition-opacity duration-150 delay-150 starting:opacity-0"
      role="status"
    >
      <span className="sr-only">{t('checkout.buyers.loading')}</span>
      <Skeleton className="h-4 w-28 rounded" />
      <div className="flex flex-col gap-2.5">
        {Array.from({ length: SKELETON_ROWS }, (_, index) => (
          <div data-testid="buyer-skeleton" key={index}>
            <Skeleton className="h-[72px] rounded-xl" />
          </div>
        ))}
      </div>
    </div>
  );
}

function Results({
  buyers,
  searched,
  failed,
  reload,
  onPick,
  selfService,
}: Pick<BuyerPickerProps, 'buyers' | 'searched' | 'failed' | 'reload'> & {
  onPick: (buyer: UserSearchResponse) => void;
  selfService: boolean;
}) {
  const { t } = useTranslation();
  const now = useNow();
  if (failed) {
    return (
      <div className="flex flex-col items-center gap-4 pt-20 text-xl text-muted-foreground">
        <p role="alert">{t('checkout.buyers.failed')}</p>
        <Button
          className="h-12 touch-manipulation px-6 text-lg transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
          onClick={reload}
        >
          {t('checkout.buyers.retry')}
        </Button>
      </div>
    );
  }
  if (!buyers) return <LoadingBuyers />;
  if (buyers.length === 0) {
    return (
      <p className="pt-20 text-center text-xl wrap-anywhere text-muted-foreground" role="status">
        {searched
          ? t('checkout.buyers.empty', { search: searched })
          : t(selfService ? 'checkout.buyers.noneCharged' : 'checkout.buyers.none')}
      </p>
    );
  }
  const label = t(
    searched
      ? 'checkout.buyers.results'
      : selfService
        ? 'checkout.buyers.recentlyCharged'
        : 'checkout.buyers.recent',
  );
  return (
    <div className="flex flex-col gap-2.5">
      <h2 className="text-xs font-extrabold tracking-wider text-muted-foreground uppercase">
        {label}
      </h2>
      <ul aria-label={label} className="flex flex-col gap-2.5">
        {buyers.map((buyer) => (
          <li key={buyer.id}>
            <BuyerRow buyer={buyer} now={now} onPick={onPick} selfService={selfService} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BuyerPicker({
  search,
  onSearch,
  onPick,
  onClose,
  selfService = false,
  isChargingOther = false,
  ...found
}: BuyerPickerProps) {
  const { t } = useTranslation();
  const { buyers, searched, failed } = found;
  const isCurrent = searched === search.trim();
  const pick = (buyer: UserSearchResponse) =>
    onPick({ id: buyer.id, name: fullName(buyer), ofAge: buyer.ofAge });
  const resetLabel = selfService
    ? isChargingOther
      ? t('checkout.buyers.chargeYourself')
      : null
    : t('checkout.buyers.clear');

  const pickFirstRow = (event: KeyboardEvent) => {
    const { key, repeat, isComposing } = event.nativeEvent;
    if (key !== 'Enter' || isComposing || event.defaultPrevented) return;
    event.preventDefault();
    const first = search.trim() !== '' && isCurrent && buyers?.[0];
    if (first && mayBuy(first) && !repeat) pick(first);
  };

  return (
    <div
      aria-label={t('checkout.buyers.label')}
      className="flex h-full min-h-0 flex-1 flex-col gap-4"
      role="dialog"
    >
      <div
        className="flex h-full min-h-0 flex-1 flex-col gap-4"
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
        role="presentation"
      >
        <div className="flex h-12 shrink-0 items-center gap-3 pr-14">
          <Button
            className="h-12 shrink-0 touch-manipulation gap-1.5 rounded-xl border-2 px-4 text-base font-bold transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
            onClick={onClose}
            variant="outline"
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
            <span>{t('checkout.buyers.back')}</span>
          </Button>
          <div className="group relative shrink-0">
            <Search
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute top-1/2 left-[15px] size-[18px] -translate-y-1/2 transition-colors',
                search === ''
                  ? 'text-muted-foreground group-focus-within:text-accent-text'
                  : 'text-accent-text',
              )}
            />
            <input
              aria-label={t('checkout.buyers.search')}
              autoComplete="off"
              className={cn(
                'h-12 w-[280px] rounded-[10px] border pr-3 pl-10 text-[15px] text-foreground transition-[border-color,background-color,box-shadow] duration-(--duration-spring) ease-spring outline-none placeholder:text-muted-foreground motion-reduce:transition-none',
                search === ''
                  ? 'border-border bg-background focus:border-primary focus:bg-card focus:ring-3 focus:ring-primary/15'
                  : 'border-primary bg-card ring-3 ring-primary/15',
              )}
              enterKeyHint="search"
              maxLength={MAX_SEARCH_LENGTH}
              onChange={(event) => onSearch(event.target.value)}
              onKeyDown={pickFirstRow}
              placeholder={t('checkout.buyers.search')}
              ref={focusWhileOpen}
              spellCheck={false}
              type="text"
              value={search}
            />
          </div>
          {resetLabel ? (
            <Button
              className="h-12 shrink-0 touch-manipulation rounded-[10px] bg-card px-4 text-sm font-semibold whitespace-nowrap text-muted-foreground transition-transform duration-100 hover:text-foreground active:scale-[0.98] motion-reduce:active:scale-100"
              onClick={() => onPick(null)}
              variant="outline"
            >
              {resetLabel}
            </Button>
          ) : null}
          <p className="text-sm text-muted-foreground" role="status">
            {buyers && !isCurrent && !failed ? (
              <span className="transition-opacity delay-300 starting:opacity-0">
                {t('checkout.buyers.searching')}
              </span>
            ) : null}
          </p>
        </div>
        <div
          aria-busy={!isCurrent && !failed}
          className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain pr-1"
          data-testid="buyer-results"
          key={searched ?? ''}
        >
          <Results {...found} onPick={pick} selfService={selfService} />
        </div>
      </div>
    </div>
  );
}
