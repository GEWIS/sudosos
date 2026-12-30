import type { ApiKeyScopeResponse } from '@sudosos/api';
import { Alert, Button, Checkbox, Input, Label, Skeleton } from '@sudosos/ui';
import { Search } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { usePermissionActionName } from '../../../lib/usePermissionActionName';
import {
  filterGroups,
  findScope,
  scopeHelp,
  toggleAttribute,
  toggleScope,
  type ScopeChoice,
  type ScopeGroup,
} from '../hooks/scopes.pure';

export type ScopePickerState = 'loading' | 'error' | 'loaded';

export interface ScopePickerProps {
  state: ScopePickerState;
  groups: readonly ScopeGroup[];
  value: readonly ApiKeyScopeResponse[];
  error?: string;
  disabled: boolean;
  onChange: (value: ApiKeyScopeResponse[]) => void;
  onRetry: () => void;
}

const LIST_CLASS = 'h-72 overflow-y-auto rounded-lg border border-border';
const SKELETON_ROWS = [0, 1, 2, 3, 4, 5];

function ScopeCheckbox({
  label,
  notes,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  notes: readonly string[];
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex gap-2">
      <Checkbox
        aria-describedby={notes.length > 0 ? `${id}-notes` : undefined}
        checked={checked}
        disabled={disabled}
        id={id}
        onCheckedChange={(next) => onChange(next === true)}
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <Label className="leading-5 font-normal" htmlFor={id}>
          {label}
        </Label>
        {notes.length > 0 ? (
          <p className="text-xs text-muted-foreground" id={`${id}-notes`}>
            {notes.join(' ')}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function ScopePicker({
  state,
  groups,
  value,
  error,
  disabled,
  onChange,
  onRetry,
}: ScopePickerProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const actionName = usePermissionActionName();
  const id = useId();
  const [query, setQuery] = useState('');
  const visible = filterGroups(groups, query, actionName);

  function notes(choice: ScopeChoice): string[] {
    const help = scopeHelp(choice);
    return [
      ...(choice.held ? [] : [t('scopes.notHeld')]),
      ...(help ? [t(`scopes.help.${help}`)] : []),
    ];
  }

  function renderChoice(choice: ScopeChoice): ReactNode {
    const scope = findScope(value, choice);
    return (
      <div className="flex flex-col gap-2" key={choice.action}>
        <ScopeCheckbox
          checked={scope !== undefined}
          disabled={disabled}
          label={actionName(choice.action)}
          notes={notes(choice)}
          onChange={(checked) => onChange(toggleScope(value, choice, checked))}
        />
        {scope && choice.optional.length > 0 ? (
          <div className="flex flex-col gap-2 pl-7">
            {choice.optional.map(({ attribute, held }) => (
              <ScopeCheckbox
                checked={scope.attributes.includes(attribute)}
                disabled={disabled}
                key={attribute}
                label={t(`scopes.attributes.${attribute}`, { defaultValue: attribute })}
                notes={held ? [] : [t('scopes.notHeld')]}
                onChange={(checked) => onChange(toggleAttribute(value, choice, attribute, checked))}
              />
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  function renderList(): ReactNode {
    if (state === 'loading') {
      return (
        <div aria-busy="true" className={LIST_CLASS} data-testid="scope-list">
          <p className="sr-only" role="status">
            {t('scopes.loading')}
          </p>
          {SKELETON_ROWS.map((row) => (
            <div className="border-b border-border p-3" key={row}>
              <Skeleton className="h-5 w-48" />
            </div>
          ))}
        </div>
      );
    }
    if (state === 'error') {
      return (
        <div className={`${LIST_CLASS} flex flex-col items-start gap-3 p-4`} data-testid="scope-list">
          <Alert className="w-full" variant="destructive">
            {t('scopes.loadError')}
          </Alert>
          <Button onClick={onRetry} type="button" variant="outline">
            {t('actions.retry')}
          </Button>
        </div>
      );
    }
    return (
      <div className={LIST_CLASS} data-testid="scope-list">
        {visible.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            {t(groups.length === 0 ? 'scopes.none' : 'scopes.noMatch')}
          </p>
        ) : (
          visible.map(({ entity, choices }) => (
            <div
              aria-labelledby={`${id}-${entity}`}
              className="grid gap-x-4 gap-y-2 border-b border-border p-3 last:border-b-0 sm:grid-cols-[13rem_1fr]"
              key={entity}
              role="group"
            >
              <span className="text-sm leading-5 font-medium wrap-anywhere" id={`${id}-${entity}`}>
                {entity}
              </span>
              <div className="flex flex-wrap gap-x-5 gap-y-2">{choices.map(renderChoice)}</div>
            </div>
          ))
        )}
      </div>
    );
  }

  return (
    <fieldset
      aria-describedby={error ? `${id}-help ${id}-error` : `${id}-help`}
      className="flex min-w-0 flex-col gap-2"
    >
      <legend className="mb-1 text-sm leading-none font-medium">{t('scopes.label')}</legend>
      <p className="text-xs text-muted-foreground" id={`${id}-help`}>
        {t('scopes.everyone')}
      </p>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          aria-label={t('scopes.filter')}
          className="pl-9"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault();
          }}
          placeholder={t('scopes.filter')}
          type="search"
          value={query}
        />
      </div>
      {renderList()}
      <p aria-live="polite" className="text-xs text-muted-foreground">
        {t('scopes.chosen', { count: value.length })}
      </p>
      {error ? (
        <p className="text-xs text-destructive" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
