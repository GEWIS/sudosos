import type { OpeningCategoriesResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from '@sudosos/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  changeOpeningCategories,
  type CategoryOption,
  type SettingsReadState,
} from '../hooks/server-settings.pure';

const ALL = 'all';

interface CategoryFieldProps {
  label: string;
  value: number | null | undefined;
  options: CategoryOption[];
  disabled: boolean;
  hintId: string | undefined;
  onChange: (id: number | null) => void;
}

function CategoryField({ label, value, options, disabled, hintId, onChange }: CategoryFieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const isDeleted = value != null && !options.some((option) => option.id === value);

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} id={`${id}-label`}>
        {label}
      </Label>
      {value === undefined ? (
        <Skeleton className="h-10 w-full rounded-lg" />
      ) : (
        <Select
          disabled={disabled}
          onValueChange={(next) => onChange(next === ALL ? null : Number(next))}
          value={isDeleted ? '' : value === null ? ALL : String(value)}
        >
          <SelectTrigger aria-describedby={hintId} aria-labelledby={`${id}-label`} id={id}>
            <SelectValue placeholder={t('operations.serverSettings.openingCategories.deleted')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('operations.serverSettings.openingCategories.all')}</SelectItem>
            {options.map((option) => (
              <SelectItem key={option.id} value={String(option.id)}>
                {option.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}

export interface OpeningCategoriesCardProps {
  state: SettingsReadState;
  value: OpeningCategoriesResponse | null;
  options: CategoryOption[];
  loadError: string | null;
  canManage: boolean;
  saving: boolean;
  saveError: string | null;
  onChange: (categories: OpeningCategoriesResponse) => void;
  onRetryLoad: () => void;
  onRetrySave: () => void;
}

export function OpeningCategoriesCard({
  state,
  value,
  options,
  loadError,
  canManage,
  saving,
  saveError,
  onChange,
  onRetryLoad,
  onRetrySave,
}: OpeningCategoriesCardProps) {
  const { t } = useTranslation();
  const hintId = useId();
  const shown = state === 'loaded' ? value : null;
  const change = (part: Partial<OpeningCategoriesResponse>) => {
    if (shown) onChange(changeOpeningCategories(shown, part, options));
  };
  const field = {
    options,
    disabled: !canManage || saving,
    hintId: canManage ? undefined : hintId,
  };

  return (
    <Card
      aria-busy={state === 'loading' || saving || undefined}
      className="flex flex-col md:col-span-2"
      data-testid="opening-categories-card"
    >
      <CardHeader>
        <CardTitle>{t('operations.serverSettings.openingCategories.title')}</CardTitle>
        <p className="max-w-prose text-sm text-muted-foreground">
          {t('operations.serverSettings.openingCategories.description')}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {state === 'error' ? null : (
          <div className="grid gap-4 md:grid-cols-2">
            <CategoryField
              {...field}
              label={t('operations.serverSettings.openingCategories.before')}
              onChange={(beforeAlcoholTimeId) => change({ beforeAlcoholTimeId })}
              value={shown?.beforeAlcoholTimeId}
            />
            <CategoryField
              {...field}
              label={t('operations.serverSettings.openingCategories.from')}
              onChange={(fromAlcoholTimeId) => change({ fromAlcoholTimeId })}
              value={shown?.fromAlcoholTimeId}
            />
          </div>
        )}
        {canManage ? null : (
          <p className="text-xs text-muted-foreground" id={hintId}>
            {t('operations.serverSettings.openingCategories.permissionHint')}
          </p>
        )}
        {loadError ? (
          <Alert title={t('operations.serverSettings.errors.loadOpeningCategories')} variant="destructive">
            <div className="flex flex-col items-start gap-2">
              <span>{loadError}</span>
              <Button onClick={onRetryLoad} size="sm" variant="outline">
                {t('operations.serverSettings.retry')}
              </Button>
            </div>
          </Alert>
        ) : null}
        {saveError ? (
          <Alert title={t('operations.serverSettings.errors.saveOpeningCategories')} variant="destructive">
            <div className="flex flex-col items-start gap-2">
              <span>{saveError}</span>
              <Button onClick={onRetrySave} size="sm" variant="outline">
                {t('operations.serverSettings.retry')}
              </Button>
            </div>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  );
}
