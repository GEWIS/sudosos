import {
  Card,
  CardContent,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sudosos/ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateRangeFields } from '../../../lib/DateRangeFields';
import { formatMonth } from '../hooks/format.pure';
import {
  describePeriod,
  fiscalYearLabel,
  fiscalYearOf,
  fiscalYearPeriod,
  fiscalYearsUntil,
  monthPeriod,
  monthsOfFiscalYear,
  type Period,
} from '../hooks/period.pure';

const WHOLE_YEAR = 'year';
const OWN_DATES = 'own';

export interface PeriodToolbarProps extends Period {
  today: string;
  onChange: (period: Period) => void;
}

export function PeriodToolbar({ since, until, today, onChange }: PeriodToolbarProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  const id = useId();
  const [draft, setDraft] = useState<{ source: string; period: Period }>();
  const source = `${since}|${until}`;
  const activeDraft = draft?.source === source ? draft.period : undefined;
  const shown = activeDraft ?? { since, until };
  const { fiscalYear, month, isWholeFiscalYear } = describePeriod({ since, until });
  const months = monthsOfFiscalYear(fiscalYear ?? fiscalYearOf(since), today);
  const monthValue = isWholeFiscalYear
    ? WHOLE_YEAR
    : month && months.includes(month)
      ? month
      : OWN_DATES;

  function applyDates(patch: { since?: string } | { until?: string }) {
    const next: Period = {
      since: 'since' in patch ? (patch.since ?? shown.since) : shown.since,
      until: 'until' in patch ? (patch.until ?? shown.until) : shown.until,
    };
    if (next.since > next.until || next.since > today) {
      setDraft({ source, period: next });
      return;
    }
    setDraft(undefined);
    if (next.since !== since || next.until !== until) onChange(next);
  }

  return (
    <Card className="shrink-0" data-testid="overview-period">
      <CardContent className="grid grid-cols-2 items-end gap-3 p-3 sm:flex sm:flex-wrap">
        <div className="flex flex-col gap-1.5 sm:w-36">
          <Label htmlFor={`${id}-year`}>{t('filters.fiscalYear')}</Label>
          <Select
            onValueChange={(value) => {
              setDraft(undefined);
              onChange(fiscalYearPeriod(Number(value)));
            }}
            value={fiscalYear === undefined ? '' : String(fiscalYear)}
          >
            <SelectTrigger id={`${id}-year`}>
              <SelectValue placeholder={t('filters.ownDates')} />
            </SelectTrigger>
            <SelectContent>
              {fiscalYearsUntil(today).map((year) => (
                <SelectItem key={year} value={String(year)}>
                  {fiscalYearLabel(year)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5 sm:w-44">
          <Label htmlFor={`${id}-month`}>{t('filters.month')}</Label>
          <Select
            onValueChange={(value) => {
              setDraft(undefined);
              onChange(
                value === WHOLE_YEAR
                  ? fiscalYearPeriod(fiscalYear ?? fiscalYearOf(since))
                  : monthPeriod(value),
              );
            }}
            value={monthValue}
          >
            <SelectTrigger id={`${id}-month`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={WHOLE_YEAR}>{t('filters.wholeYear')}</SelectItem>
              {monthValue === OWN_DATES ? (
                <SelectItem disabled value={OWN_DATES}>
                  {t('filters.ownDates')}
                </SelectItem>
              ) : null}
              {months.map((key) => (
                <SelectItem key={key} value={key}>
                  {formatMonth(key, i18n.language)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DateRangeFields
          className="sm:w-44"
          clearable={false}
          keyPrefix="financial-reporting.filters"
          maxSince={today}
          onChange={applyDates}
          since={shown.since}
          until={shown.until}
        />
      </CardContent>
    </Card>
  );
}
