import { Skeleton } from '@sudosos/ui';
import { useId, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { groupTillsByOwner, type PairableTill } from '../hooks/till-groups.pure';

export interface TillChoiceProps {
  tills: readonly PairableTill[] | null;
  error?: string;
  radio: Omit<ComponentProps<'input'>, 'type' | 'value' | 'id'>;
}

export function TillChoice({ tills, error, radio }: TillChoiceProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'pair' });
  const id = useId();
  return (
    <div
      aria-describedby={error ? `${id}-error` : undefined}
      aria-invalid={error ? true : undefined}
      aria-labelledby={`${id}-label`}
      className="grid gap-3"
      role="radiogroup"
    >
      <p className="text-sm font-medium leading-none" id={`${id}-label`}>
        {t('till')}
      </p>
      {tills ? (
        groupTillsByOwner(tills).map((group) => (
          <div
            aria-labelledby={`${id}-owner-${group.ownerId}`}
            className="grid gap-1"
            key={group.ownerId}
            role="group"
          >
            <p
              className="text-sm font-semibold wrap-anywhere text-muted-foreground"
              id={`${id}-owner-${group.ownerId}`}
            >
              {group.ownerName}
            </p>
            {group.tills.map((till) => (
              <TillOption id={`${id}-till-${till.id}`} key={till.id} radio={radio} till={till} />
            ))}
          </div>
        ))
      ) : (
        <TillSkeleton />
      )}
      {error ? (
        <p className="text-xs text-destructive" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

function TillOption({ id, till, radio }: { id: string; till: PairableTill; radio: TillChoiceProps['radio'] }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'pair' });
  return (
    <label
      className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-muted has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
      htmlFor={id}
    >
      <span className="relative grid size-5 shrink-0 place-items-center">
        <input
          {...radio}
          aria-describedby={`${id}-mode`}
          aria-labelledby={`${id}-name`}
          className="peer size-5 cursor-pointer appearance-none rounded-full border-2 border-muted-foreground bg-card outline-none checked:border-foreground"
          id={id}
          type="radio"
          value={String(till.id)}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute hidden size-2.5 rounded-full bg-foreground peer-checked:block"
        />
      </span>
      <span className="grid min-w-0">
        <span className="leading-6 wrap-anywhere" id={`${id}-name`}>
          {till.name}
        </span>
        <span className="text-xs text-muted-foreground" id={`${id}-mode`}>
          {t(till.useAuthentication ? 'mode.members' : 'mode.cashier')}
        </span>
      </span>
    </label>
  );
}

function TillSkeleton() {
  return (
    <div className="grid gap-1">
      <div className="flex h-5 items-center">
        <Skeleton className="h-4 w-32" />
      </div>
      <div className="flex min-h-14 items-center gap-3 px-3 py-2">
        <Skeleton className="size-5 rounded-full" />
        <div className="grid">
          <div className="flex h-6 items-center">
            <Skeleton className="h-4 w-24" />
          </div>
          <div className="flex h-4 items-center">
            <Skeleton className="h-3 w-40" />
          </div>
        </div>
      </div>
    </div>
  );
}
