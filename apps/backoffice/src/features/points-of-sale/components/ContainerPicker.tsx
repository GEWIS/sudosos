import { useAttachableContainers } from '@sudosos/api';
import { Button, Checkbox, Input, Skeleton } from '@sudosos/ui';
import { Search } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { personName, type AttachedContainer } from '../hooks/pos.pure';

export interface ContainerPickerProps {
  ownerId: number;
  selected: readonly AttachedContainer[];
  onToggle: (container: AttachedContainer) => void;
}

export function ContainerPicker({ ownerId, selected, onToggle }: ContainerPickerProps) {
  const { t } = useTranslation();
  const id = useId();
  const [search, setSearch] = useState('');
  const { containers, isError, isSuccess, hasMore, refetch } = useAttachableContainers(
    ownerId,
    search,
  );
  const selectedIds = new Set(selected.map((container) => container.id));

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          aria-label={t('points-of-sale.containers.searchLabel')}
          className="h-9 pl-9"
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault();
          }}
          placeholder={t('points-of-sale.containers.searchPlaceholder')}
          type="search"
          value={search}
        />
      </div>

      <div
        aria-busy={!isSuccess && !isError}
        className="h-[clamp(9rem,22dvh,14rem)] overflow-y-auto overscroll-contain rounded-lg border border-border"
        data-testid="container-picker-options"
      >
        {isError ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
            <p className="text-sm text-muted-foreground" role="alert">
              {t('points-of-sale.containers.loadError')}
            </p>
            <Button onClick={() => void refetch()} size="sm" variant="outline">
              {t('points-of-sale.actions.retry')}
            </Button>
          </div>
        ) : !isSuccess ? (
          <div className="flex flex-col gap-4 p-3">
            {[0, 1, 2, 3].map((row) => (
              <div className="flex items-center gap-3" key={row}>
                <Skeleton className="size-5" />
                <Skeleton className="h-5 w-40" />
              </div>
            ))}
          </div>
        ) : containers.length === 0 ? (
          <p className="flex h-full items-center justify-center p-4 text-sm text-muted-foreground">
            {t('points-of-sale.containers.noMatches')}
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {containers.map((container) => (
              <li key={container.id}>
                <label
                  className="flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors duration-100 hover:bg-muted/45 active:bg-muted/75 motion-reduce:transition-none"
                  htmlFor={`${id}-${container.id}`}
                >
                  <Checkbox
                    aria-label={container.name}
                    checked={selectedIds.has(container.id)}
                    id={`${id}-${container.id}`}
                    onCheckedChange={() => onToggle(container)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {container.name}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {personName(container.owner)}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {container.public
                      ? t('points-of-sale.containers.public')
                      : t('points-of-sale.containers.private')}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="min-h-4 text-xs tabular-nums text-muted-foreground" role="status">
        {t('points-of-sale.containers.selected', { count: selected.length })}
        {hasMore ? `. ${t('points-of-sale.containers.more')}` : ''}
      </p>
    </div>
  );
}
