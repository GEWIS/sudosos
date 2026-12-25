import { filterTills, groupTillsByOwner, TILL_SEARCH_THRESHOLD } from '@sudosos/api';
import { cn, Input, Skeleton } from '@sudosos/ui';
import { Search, Store, UserCheck, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PairableTill } from '../hooks/till-groups.pure';

export interface TillChoiceProps {
  tills: readonly PairableTill[] | null;
  error?: string;
  name: string;
  value: string;
  onBlur: () => void;
  onChange: (tillId: string) => void;
}

export function TillChoice({ tills, error, name, value, onBlur, onChange }: TillChoiceProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'pair' });
  const id = useId();
  const [query, setQuery] = useState('');
  const showSearch = tills !== null && tills.length > TILL_SEARCH_THRESHOLD;
  const visibleTills = tills ? (showSearch ? filterTills(tills, query) : tills) : null;
  const groups = visibleTills ? groupTillsByOwner(visibleTills) : null;
  const singleTile = tills !== null && tills.length === 1;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-medium leading-5" id={`${id}-label`}>
          {t('till')}
        </p>
        <div
          aria-hidden="true"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-5 text-muted-foreground"
        >
          <span className="inline-flex items-center gap-1">
            <UserCheck className="size-3.5 shrink-0" />
            {t('modeShort.members')}
          </span>
          <span className="inline-flex items-center gap-1">
            <Store className="size-3.5 shrink-0" />
            {t('modeShort.cashier')}
          </span>
        </div>
      </div>
      {showSearch ? (
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label={t('searchLabel')}
            className="h-11 pr-10 pl-9 text-base sm:text-sm [&::-webkit-search-cancel-button]:appearance-none"
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('searchPlaceholder')}
            type="search"
            value={query}
          />
          {query ? (
            <button
              aria-label={t('clearSearch')}
              className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              onClick={() => setQuery('')}
              type="button"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          ) : null}
        </div>
      ) : null}
      <div
        aria-describedby={error ? `${id}-error` : undefined}
        aria-invalid={error ? true : undefined}
        aria-labelledby={`${id}-label`}
        className="grid gap-3.5"
        role="radiogroup"
      >
        {groups ? (
          groups.length > 0 ? (
            groups.map((group) => (
              <div
                aria-labelledby={`${id}-owner-${group.ownerId}`}
                className="grid gap-1.5"
                key={group.ownerId}
                role="group"
              >
                <p
                  className="text-xs font-semibold uppercase tracking-wide leading-4 wrap-anywhere text-muted-foreground"
                  id={`${id}-owner-${group.ownerId}`}
                >
                  {group.ownerName}
                </p>
                <div className={cn('grid gap-2', singleTile ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3')}>
                  {group.tills.map((till) => (
                    <TillOption
                      checked={value === String(till.id)}
                      id={`${id}-till-${till.id}`}
                      key={till.id}
                      name={name}
                      onBlur={onBlur}
                      onSelect={onChange}
                      till={till}
                    />
                  ))}
                </div>
              </div>
            ))
          ) : (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {t('noMatches', { query: query.trim() })}
            </p>
          )
        ) : (
          <TillSkeleton />
        )}
      </div>
      {error ? (
        <p className="text-xs text-destructive" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

function TillOption({
  id,
  till,
  checked,
  name,
  onBlur,
  onSelect,
}: {
  id: string;
  till: PairableTill;
  checked: boolean;
  name: string;
  onBlur: () => void;
  onSelect: (tillId: string) => void;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'pair' });
  const modeText = t(till.useAuthentication ? 'mode.members' : 'mode.cashier');
  const ModeIcon = till.useAuthentication ? UserCheck : Store;

  return (
    <label
      className={cn(
        'flex min-h-16 cursor-pointer flex-col justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5 shadow-xs transition-colors hover:border-muted-foreground/50 hover:bg-muted/40 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
        checked &&
          'border-accent-text bg-primary-soft ring-1 ring-accent-text hover:border-accent-text hover:bg-primary-soft',
      )}
      htmlFor={id}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="relative grid size-4 shrink-0 place-items-center">
          <input
            aria-describedby={`${id}-mode`}
            aria-labelledby={`${id}-name`}
            checked={checked}
            className="peer size-4 cursor-pointer appearance-none rounded-full border-2 border-muted-foreground bg-card outline-none checked:border-accent-text"
            id={id}
            name={name}
            onBlur={onBlur}
            onChange={() => onSelect(String(till.id))}
            type="radio"
            value={String(till.id)}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute hidden size-2 rounded-full bg-accent-text peer-checked:block"
          />
        </span>
        <span
          aria-hidden="true"
          className={cn('text-muted-foreground', checked && 'text-accent-text')}
          title={modeText}
        >
          <ModeIcon className="size-4 shrink-0" />
        </span>
      </span>
      <span className="text-sm font-medium leading-5 wrap-anywhere text-foreground" id={`${id}-name`}>
        {till.name}
      </span>
      <span className="sr-only" id={`${id}-mode`}>
        {modeText}
      </span>
    </label>
  );
}

function TillSkeleton() {
  return (
    <div className="grid gap-1.5">
      <div className="flex h-4 items-center">
        <Skeleton className="h-3 w-28" />
      </div>
      <div className="grid grid-cols-1 gap-2">
        <div className="flex min-h-16 flex-col justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="size-4 rounded-full" />
            <Skeleton className="size-4 rounded" />
          </div>
          <div className="flex h-5 items-center">
            <Skeleton className="h-3.5 w-24" />
          </div>
        </div>
      </div>
    </div>
  );
}
