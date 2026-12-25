import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@sudosos/ui';
import { Check, ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface MultiSelectGroup<T extends string> {
  label?: string;
  options: readonly { value: T; label: string }[];
}

export interface MultiSelectFilterProps<T extends string> {
  label: string;
  summary: string;
  groups: readonly MultiSelectGroup<T>[];
  selected: readonly T[];
  onChange: (selected: readonly T[], followsChange: boolean) => void;
}

export function MultiSelectFilter<T extends string>({
  label,
  summary,
  groups,
  selected,
  onChange,
}: MultiSelectFilterProps<T>) {
  const { t } = useTranslation(undefined, { keyPrefix: 'audit-log' });
  const id = useId();
  const [changed, setChanged] = useState(false);
  const all = groups.flatMap((group) => group.options.map((option) => option.value));

  function change(next: readonly T[]) {
    onChange(next, changed);
    setChanged(true);
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm leading-none font-medium text-foreground" id={`${id}-label`}>
        {label}
      </span>
      <DropdownMenu onOpenChange={() => setChanged(false)}>
        <DropdownMenuTrigger
          aria-labelledby={`${id}-label ${id}-value`}
          className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground transition-[color,background-color,border-color,box-shadow] outline-hidden focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/15 motion-reduce:transition-none"
        >
          <span className="truncate" id={`${id}-value`}>
            {summary}
          </span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          aria-labelledby={`${id}-label`}
          className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto"
        >
          <DropdownMenuItem
            disabled={selected.length === all.length}
            onSelect={(event) => {
              event.preventDefault();
              change(all);
            }}
          >
            {t('filters.selectAll')}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={selected.length === 0}
            onSelect={(event) => {
              event.preventDefault();
              change([]);
            }}
          >
            {t('filters.clearSelection')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {groups.map((group, index) => (
            <div key={group.label ?? index} role="group" aria-label={group.label}>
              {group.label ? <DropdownMenuLabel>{group.label}</DropdownMenuLabel> : null}
              {group.options.map((option) => {
                const checked = selected.includes(option.value);
                return (
                  <DropdownMenuItem
                    aria-checked={checked}
                    key={option.value}
                    onSelect={(event) => {
                      event.preventDefault();
                      change(
                        all.filter((value) =>
                          value === option.value ? !checked : selected.includes(value),
                        ),
                      );
                    }}
                    role="menuitemcheckbox"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex size-5 shrink-0 items-center justify-center rounded border border-border bg-card text-primary-foreground',
                        checked && 'border-primary bg-primary',
                      )}
                    >
                      {checked ? <Check /> : null}
                    </span>
                    <span className="min-w-0 flex-1">{option.label}</span>
                  </DropdownMenuItem>
                );
              })}
            </div>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
