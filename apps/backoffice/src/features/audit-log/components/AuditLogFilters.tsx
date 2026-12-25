import {
  Button,
  Card,
  CardContent,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sudosos/ui';
import { X } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccountPicker } from '../../../lib/AccountPicker';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { DateRangeFields } from '../../../lib/DateRangeFields';
import { actionsOfKinds, ALL_KINDS, KIND_OF_ACTION } from '../hooks/kinds.pure';
import {
  AUTHORS,
  hasActiveFilters,
  lastDays,
  PERIOD_PRESETS,
  type AuditLogFilterPatch,
  type AuditLogSearch,
} from '../hooks/search.pure';
import { MultiSelectFilter } from './MultiSelectFilter';
import { NumberFilter } from './NumberFilter';

const EVERYONE = 'everyone';

export interface AuditLogFiltersProps {
  search: AuditLogSearch;
  canReadPeople: boolean;
  personName?: string;
  onFilter: (patch: AuditLogFilterPatch, replace?: boolean) => void;
  onPickPerson: (person: { id: number; label: string }) => void;
  onClear: () => void;
}

export function AuditLogFilters({
  search,
  canReadPeople,
  personName,
  onFilter,
  onPickPerson,
  onClear,
}: AuditLogFiltersProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'audit-log' });
  const id = useId();
  const [clearCount, setClearCount] = useState(0);
  const byLabel = (a: { label: string }, b: { label: string }) =>
    a.label.localeCompare(b.label, i18n.language);

  const kindOptions = ALL_KINDS.map((kind) => ({ value: kind, label: t(`kinds.${kind}`) })).sort(
    byLabel,
  );
  const fittingActions = actionsOfKinds(search.kinds);
  const actionGroups = kindOptions
    .map(({ value: kind, label }) => ({
      label,
      options: fittingActions
        .filter((action) => KIND_OF_ACTION[action] === kind)
        .map((action) => ({ value: action, label: t(`events.${action}`) })),
    }))
    .filter((group) => group.options.length > 0);

  const [onlyKind] = search.kinds;
  const [onlyAction] = search.actions;
  const kindSummary =
    onlyKind === undefined
      ? t('filters.allKinds')
      : search.kinds.length === 1
        ? t(`kinds.${onlyKind}`)
        : t('filters.kindsSelected', { count: search.kinds.length });
  const actionSummary =
    onlyAction === undefined
      ? t('filters.allActions')
      : search.actions.length === 1
        ? t(`events.${onlyAction}`)
        : t('filters.actionsSelected', { count: search.actions.length });

  return (
    <Card className="shrink-0" data-testid="audit-log-filters">
      <CardContent className="grid grid-cols-2 items-end gap-3 p-4 lg:grid-cols-5">
        <DateRangeFields
          keyPrefix="audit-log.filters"
          onChange={onFilter}
          since={search.since}
          until={search.until}
        />
        <div
          aria-label={t('filters.presets')}
          className="col-span-2 flex h-10 flex-wrap items-center gap-1.5"
          role="group"
        >
          {PERIOD_PRESETS.map(({ key, days }) => {
            const period = lastDays(days);
            const active = search.since === period.since && search.until === period.until;
            return (
              <Button
                aria-pressed={active}
                key={key}
                onClick={() => onFilter(active ? { since: undefined, until: undefined } : period)}
                size="sm"
                type="button"
                variant={active ? 'primary' : 'outline'}
              >
                {t(`filters.${key}`)}
              </Button>
            );
          })}
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={`${id}-by`} id={`${id}-by-label`}>
            {t('filters.by')}
          </Label>
          <Select
            onValueChange={(value) => onFilter({ by: AUTHORS.find((author) => author === value) })}
            value={search.by ?? EVERYONE}
          >
            <SelectTrigger aria-labelledby={`${id}-by-label`} id={`${id}-by`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[EVERYONE, ...AUTHORS].map((author) => (
                <SelectItem key={author} value={author}>
                  {t(`filters.byOptions.${author}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {canReadPeople ? (
          <AccountPicker
            className="min-w-0"
            enabled
            includeClosed
            key={clearCount}
            keyPrefix="audit-log"
            label={t('filters.person')}
            onChange={(actor) => onFilter({ actor })}
            onPickUser={onPickPerson}
            placeholder={t('filters.personPlaceholder')}
            searchOnly
            selectedLabel={personName}
            value={search.actor}
          />
        ) : search.actor !== undefined ? (
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm leading-none font-medium text-foreground">
              {t('filters.person')}
            </span>
            <div className="flex h-10 items-center gap-1 rounded-lg border border-border bg-muted/40 pr-1 pl-3 text-sm text-foreground">
              <span className="min-w-0 flex-1 truncate" data-testid="audit-log-person">
                {personName}
              </span>
              <Button
                aria-label={t('filters.clearPerson')}
                className="size-8 shrink-0 px-0"
                onClick={() => onFilter({ actor: undefined })}
                type="button"
                variant="ghost"
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            </div>
          </div>
        ) : null}
        <MultiSelectFilter
          groups={[{ options: kindOptions }]}
          label={t('filters.kinds')}
          onChange={(kinds, followsChange) => onFilter({ kinds }, followsChange)}
          selected={search.kinds}
          summary={kindSummary}
        />
        <MultiSelectFilter
          groups={actionGroups}
          label={t('filters.actions')}
          onChange={(actions, followsChange) => onFilter({ actions }, followsChange)}
          selected={search.actions}
          summary={actionSummary}
        />
        <NumberFilter
          disabled={search.kinds.length !== 1}
          onCommit={(entityId) => onFilter({ id: entityId })}
          value={search.id}
        />
        <div className="flex h-10 items-center justify-end lg:col-start-5">
          <ClearFiltersButton
            disabled={!hasActiveFilters(search)}
            onClick={() => {
              setClearCount((count) => count + 1);
              onClear();
            }}
          >
            {t('actions.clearFilters')}
          </ClearFiltersButton>
        </div>
      </CardContent>
    </Card>
  );
}
