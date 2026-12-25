import type { PointOfSaleWithContainersResponse } from '@sudosos/api';
import {
  GEWIS_THEMES,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type GewisTheme,
} from '@sudosos/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { automaticTheme, shownTheme, type PosDraft } from '../hooks/pos.pure';

const AUTOMATIC = 'automatic';

function ThemeName({ theme }: { theme: GewisTheme }) {
  const { t } = useTranslation();

  return (
    <span className="inline-flex items-center gap-2">
      <span className="flex" data-theme={theme}>
        <span
          aria-hidden="true"
          className="size-3.5 rounded-full border border-border bg-primary"
        />
      </span>
      {t(`points-of-sale.themes.${theme}`)}
    </span>
  );
}

export function PosThemeReadout({
  pointOfSale,
}: {
  pointOfSale: PointOfSaleWithContainersResponse;
}) {
  const { t } = useTranslation();

  return (
    <dl className="flex items-center justify-between gap-3 text-sm">
      <dt className="text-muted-foreground">{t('points-of-sale.theme.label')}</dt>
      <dd className="min-w-0 text-foreground">
        <ThemeName theme={shownTheme(pointOfSale)} />
      </dd>
    </dl>
  );
}

export interface PosThemeFieldProps {
  pointOfSale: PointOfSaleWithContainersResponse;
  draft: PosDraft;
  disabled: boolean;
  onChange: (themeOverride: GewisTheme | null) => void;
}

export function PosThemeField({ pointOfSale, draft, disabled, onChange }: PosThemeFieldProps) {
  const { t } = useTranslation();
  const id = useId();

  function hint(): string {
    if (draft.themeOverride !== null) return t('points-of-sale.theme.pickedHint');
    if (draft.useAuthentication) return t('points-of-sale.theme.selfServiceHint');
    const theme = automaticTheme(pointOfSale);
    return theme
      ? t('points-of-sale.theme.ownerThemeHint', { theme: t(`points-of-sale.themes.${theme}`) })
      : t('points-of-sale.theme.ownerHint');
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} id={`${id}-label`}>
        {t('points-of-sale.theme.label')}
      </Label>
      <Select
        disabled={disabled}
        onValueChange={(next) => onChange(GEWIS_THEMES.find((theme) => theme === next) ?? null)}
        value={draft.themeOverride ?? AUTOMATIC}
      >
        <SelectTrigger
          aria-describedby={`${id}-hint`}
          aria-labelledby={`${id}-label`}
          className="h-9"
          id={id}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={AUTOMATIC}>{t('points-of-sale.theme.automatic')}</SelectItem>
          {GEWIS_THEMES.map((theme) => (
            <SelectItem key={theme} value={theme}>
              <ThemeName theme={theme} />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground" id={`${id}-hint`}>
        {hint()}
      </p>
    </div>
  );
}
