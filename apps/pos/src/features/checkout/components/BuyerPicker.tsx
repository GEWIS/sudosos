import type { useBuyerSearch, UserSearchResponse } from '@sudosos/api';
import { Button, cn, Input, Skeleton, useNow } from '@sudosos/ui';
import { X } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { fullName, isRecent, mayBuy, saleAge } from '../hooks/buyers.pure';
import type { Checkout } from '../hooks/useCheckout';
import { AgeMark } from './AgeMark';

const SKELETON_ROWS = 8;
const MAX_SEARCH_LENGTH = 100;

export interface BuyerPickerProps extends ReturnType<typeof useBuyerSearch> {
  search: string;
  onSearch: (search: string) => void;
  onPick: Checkout['pickBuyer'];
  onClose: () => void;
}

function focusWhileOpen(field: HTMLInputElement) {
  const before = document.activeElement;
  field.focus();
  return () => {
    if (before instanceof HTMLElement) before.focus();
  };
}

function LatestSale({
  sale,
  now,
}: {
  sale: NonNullable<UserSearchResponse['latestTransaction']>;
  now: number;
}) {
  const { t, i18n } = useTranslation();
  return (
    <span className="min-w-0 flex-1 text-sm leading-5">
      <span className="flex items-center gap-2">
        <span
          className={cn(
            'shrink-0 whitespace-nowrap',
            isRecent(sale.createdAt, now) &&
              'rounded-full bg-primary px-2 font-bold text-primary-foreground',
          )}
        >
          {saleAge(sale.createdAt, now, i18n.language)}
        </span>{' '}
        <span className="truncate text-muted-foreground">
          {t('checkout.sales.by', { cashier: fullName(sale.createdBy) })}
        </span>
      </span>{' '}
      <span className="block truncate">
        {sale.products.map((product) => t('checkout.sales.product', { ...product })).join(', ')}
      </span>
    </span>
  );
}

function BuyerRow({
  buyer,
  now,
  onPick,
}: {
  buyer: UserSearchResponse;
  now: number;
  onPick: (buyer: UserSearchResponse) => void;
}) {
  const { t } = useTranslation();
  const { nickname, memberId, ofAge, latestTransaction } = buyer;
  const isAllowed = mayBuy(buyer);
  return (
    <button
      aria-disabled={!isAllowed}
      className={cn(
        'flex h-[52px] w-full cursor-pointer touch-manipulation items-center gap-4 rounded-lg border border-border bg-card px-4 text-left shadow-sm select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:bg-muted',
        !isAllowed && 'cursor-not-allowed bg-muted text-muted-foreground shadow-none',
      )}
      data-testid="buyer-row"
      onClick={() => {
        if (isAllowed) onPick(buyer);
      }}
      type="button"
    >
      <span className="min-w-0 flex-1 leading-5">
        <span className="flex items-center gap-2">
          <span className="truncate text-base font-semibold" data-testid="buyer-name">
            {fullName(buyer)}
          </span>{' '}
          {nickname ? <span className="max-w-32 shrink-0 truncate text-sm">“{nickname}”</span> : null}{' '}
          {ofAge ? null : <AgeMark />}
        </span>{' '}
        <span className="block truncate text-sm">
          <span className="text-muted-foreground tabular-nums">{memberId}</span>{' '}
          {isAllowed ? null : (
            <span className="font-semibold">{t('checkout.buyers.notAccepted')}</span>
          )}
        </span>
      </span>{' '}
      {latestTransaction ? <LatestSale now={now} sale={latestTransaction} /> : null}
    </button>
  );
}

function LoadingBuyers() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3" role="status">
      <span className="sr-only">{t('checkout.buyers.loading')}</span>
      {Array.from({ length: SKELETON_ROWS }, (_, index) => (
        <div data-testid="buyer-skeleton" key={index}>
          <Skeleton className="h-[52px]" />
        </div>
      ))}
    </div>
  );
}

function Results({
  buyers,
  searched,
  failed,
  reload,
  onPick,
}: Pick<BuyerPickerProps, 'buyers' | 'searched' | 'failed' | 'reload'> & {
  onPick: (buyer: UserSearchResponse) => void;
}) {
  const { t } = useTranslation();
  const now = useNow();
  if (failed) {
    return (
      <div className="flex flex-col items-center gap-4 pt-20 text-xl text-muted-foreground">
        <p role="alert">{t('checkout.buyers.failed')}</p>
        <Button className="h-12 touch-manipulation px-6 text-lg" onClick={reload}>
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
          : t('checkout.buyers.none')}
      </p>
    );
  }
  return (
    <ul
      aria-label={t(searched ? 'checkout.buyers.results' : 'checkout.buyers.recent')}
      className="flex flex-col gap-3"
    >
      {buyers.map((buyer) => (
        <li key={buyer.id}>
          <BuyerRow buyer={buyer} now={now} onPick={onPick} />
        </li>
      ))}
    </ul>
  );
}

export function BuyerPicker({
  search,
  onSearch,
  onPick,
  onClose,
  ...found
}: BuyerPickerProps) {
  const { t } = useTranslation();
  const { buyers, searched, failed } = found;
  const isCurrent = searched === search.trim();
  const pick = (buyer: UserSearchResponse) =>
    onPick({ id: buyer.id, name: fullName(buyer), ofAge: buyer.ofAge });

  const pickFirstRow = (event: KeyboardEvent) => {
    const { key, repeat, isComposing } = event.nativeEvent;
    if (key !== 'Enter' || isComposing || event.defaultPrevented) return;
    event.preventDefault();
    const first = search.trim() !== '' && isCurrent && buyers?.[0];
    if (first && mayBuy(first) && !repeat) pick(first);
  };

  return (
    <div aria-label={t('checkout.buyers.label')} role="dialog">
      <div
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
        role="presentation"
      >
        <Button
          aria-label={t('checkout.buyers.close')}
          className="absolute top-[75px] left-[67px] h-12 w-14 touch-manipulation p-0"
          onClick={onClose}
        >
          <X aria-hidden="true" className="size-8" />
        </Button>
        <Input
          aria-label={t('checkout.buyers.search')}
          autoComplete="off"
          className="absolute top-[75px] left-[139px] h-12 w-[195px] text-lg"
          enterKeyHint="search"
          maxLength={MAX_SEARCH_LENGTH}
          onChange={(event) => onSearch(event.target.value)}
          onKeyDown={pickFirstRow}
          placeholder={t('checkout.buyers.search')}
          ref={focusWhileOpen}
          spellCheck={false}
          value={search}
        />
        <Button
          className="absolute top-[75px] left-[350px] h-12 w-[145px] touch-manipulation px-2 text-lg font-normal whitespace-nowrap"
          onClick={() => onPick(null)}
        >
          {t('checkout.buyers.noOne')}
        </Button>
        <p
          className="absolute top-[75px] left-[515px] text-base leading-[48px] text-muted-foreground"
          role="status"
        >
          {buyers && !isCurrent && !failed ? (
            <span className="transition-opacity delay-300 starting:opacity-0">
              {t('checkout.buyers.searching')}
            </span>
          ) : null}
        </p>
        <div
          aria-busy={!isCurrent && !failed}
          className="absolute top-[135px] right-[419px] bottom-[116px] left-[59px] overflow-x-hidden overflow-y-auto overscroll-contain p-2"
          data-testid="buyer-results"
          key={searched}
        >
          <Results {...found} onPick={pick} />
        </div>
      </div>
    </div>
  );
}
