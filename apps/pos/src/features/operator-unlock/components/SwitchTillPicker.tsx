import {
  filterTills,
  groupTillsByOwner,
  TILL_SEARCH_THRESHOLD,
  type TillSummary,
} from '@sudosos/api';
import { Alert, Button, cn, Input, Skeleton } from '@sudosos/ui';
import { LoaderCircle, Search, Store, UserCheck, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface SwitchTillPickerProps {
  currentTillId: number;
  tills: readonly TillSummary[] | undefined;
  isError: boolean;
  onRetry: () => void;
  switchingId: number | null;
  switchFailed: boolean;
  disabled: boolean;
  onSwitch: (posId: number) => void;
}

export function SwitchTillPicker({
  currentTillId,
  tills,
  isError,
  onRetry,
  switchingId,
  switchFailed,
  disabled,
  onSwitch,
}: SwitchTillPickerProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'operator-unlock.settings' });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="text-base font-medium text-foreground">{t('switchHeading')}</h2>
        <div
          aria-hidden="true"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground"
        >
          <span className="inline-flex items-center gap-1.5">
            <UserCheck className="size-4 shrink-0" />
            {t('modeShort.members')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Store className="size-4 shrink-0" />
            {t('modeShort.cashier')}
          </span>
        </div>
      </div>
      {switchFailed ? <Alert variant="destructive">{t('switchFailed')}</Alert> : null}
      <div className="flex h-96 flex-col gap-3" data-testid="settings-tills-area">
        {isError ? (
          <div className="flex flex-col items-start gap-4 rounded-lg border border-destructive/30 bg-destructive-bg p-5">
            <p className="text-lg font-medium text-foreground">{t('loadFailed')}</p>
            <Button
              className="h-12 px-5 text-base transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
              onClick={onRetry}
              variant="secondary"
            >
              {t('retry')}
            </Button>
          </div>
        ) : tills === undefined ? (
          <LoadingTills />
        ) : tills.length === 0 ? (
          <p className="py-4 text-lg text-muted-foreground">{t('empty')}</p>
        ) : (
          <TillGrid
            currentTillId={currentTillId}
            disabled={disabled}
            onSwitch={onSwitch}
            switchingId={switchingId}
            tills={tills}
          />
        )}
      </div>
    </div>
  );
}

function TillGrid({
  tills,
  currentTillId,
  switchingId,
  disabled,
  onSwitch,
}: Pick<SwitchTillPickerProps, 'currentTillId' | 'switchingId' | 'disabled' | 'onSwitch'> & {
  tills: readonly TillSummary[];
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'operator-unlock.settings' });
  const id = useId();
  const [query, setQuery] = useState('');
  const showSearch = tills.length > TILL_SEARCH_THRESHOLD;
  const groups = groupTillsByOwner(showSearch ? filterTills(tills, query) : tills);

  return (
    <>
      {showSearch ? (
        <div className="relative shrink-0">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label={t('searchLabel')}
            autoComplete="off"
            className="h-12 pr-12 pl-11 text-base [&::-webkit-search-cancel-button]:appearance-none"
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('searchPlaceholder')}
            type="search"
            value={query}
          />
          {query ? (
            <button
              aria-label={t('clearSearch')}
              className="absolute top-1/2 right-1 grid size-10 -translate-y-1/2 cursor-pointer touch-manipulation place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              onClick={() => setQuery('')}
              type="button"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="relative -m-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-1">
        {groups.length === 0 ? (
          <p className="py-4 text-center text-base wrap-anywhere text-muted-foreground">
            {t('noMatches', { query: query.trim() })}
          </p>
        ) : (
          groups.map((group) => (
            <div
              aria-labelledby={`${id}-owner-${group.ownerId}`}
              className="flex shrink-0 flex-col gap-2"
              key={group.ownerId}
              role="group"
            >
              <p
                className="text-xs leading-4 font-semibold tracking-wide wrap-anywhere text-muted-foreground uppercase"
                id={`${id}-owner-${group.ownerId}`}
              >
                {group.ownerName}
              </p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {group.tills.map((till) => (
                  <TillTile
                    disabled={disabled}
                    id={`${id}-till-${till.id}`}
                    isCurrent={till.id === currentTillId}
                    isPending={till.id === switchingId}
                    key={till.id}
                    onSwitch={onSwitch}
                    till={till}
                  />
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}

function TillTile({
  id,
  till,
  isCurrent,
  isPending,
  disabled,
  onSwitch,
}: {
  id: string;
  till: TillSummary;
  isCurrent: boolean;
  isPending: boolean;
  disabled: boolean;
  onSwitch: (posId: number) => void;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'operator-unlock.settings' });
  const ModeIcon = till.useAuthentication ? UserCheck : Store;

  return (
    <button
      aria-busy={isPending || undefined}
      aria-current={isCurrent ? 'true' : undefined}
      aria-describedby={`${id}-mode`}
      aria-labelledby={`${id}-name`}
      className={cn(
        'flex min-h-20 min-w-0 touch-manipulation flex-col justify-between gap-2 rounded-xl border px-3.5 py-3 text-left shadow-xs transition-[transform,background-color,border-color] duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        isCurrent
          ? 'border-accent-text bg-primary-soft ring-1 ring-accent-text'
          : 'cursor-pointer border-border bg-card enabled:hover:border-muted-foreground/50 enabled:hover:bg-muted/40 enabled:active:scale-[0.98] disabled:cursor-default motion-reduce:enabled:active:scale-100',
        disabled && !isCurrent && !isPending && 'opacity-50',
      )}
      disabled={isCurrent || disabled}
      onClick={() => onSwitch(till.id)}
      type="button"
    >
      <span className="flex w-full items-center justify-between gap-2">
        {isPending ? (
          <LoaderCircle
            aria-hidden="true"
            className="size-5 shrink-0 text-accent-text motion-safe:animate-spin"
          />
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              'grid size-5 shrink-0 place-items-center rounded-full border-2 bg-card',
              isCurrent ? 'border-accent-text' : 'border-muted-foreground',
            )}
          >
            {isCurrent ? <span className="size-2.5 rounded-full bg-accent-text" /> : null}
          </span>
        )}
        <ModeIcon
          aria-hidden="true"
          className={cn('size-5 shrink-0', isCurrent ? 'text-accent-text' : 'text-muted-foreground')}
        />
      </span>
      <span
        className="text-base leading-5 font-medium wrap-anywhere text-foreground"
        id={`${id}-name`}
      >
        {till.name}
      </span>
      <span className="sr-only" id={`${id}-mode`}>
        {t(till.useAuthentication ? 'mode.members' : 'mode.cashier')}
      </span>
    </button>
  );
}

function LoadingTills() {
  const { t } = useTranslation(undefined, { keyPrefix: 'operator-unlock.settings' });
  return (
    <div className="flex flex-col gap-2" role="status">
      <span className="sr-only">{t('loading')}</span>
      <Skeleton className="h-4 w-28" />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {[0, 1, 2].map((tile) => (
          <Skeleton className="h-20 rounded-xl" key={tile} />
        ))}
      </div>
    </div>
  );
}
