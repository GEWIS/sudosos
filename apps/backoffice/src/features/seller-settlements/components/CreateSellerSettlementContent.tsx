import type {
  ReportResponse,
  SalesDayResponse,
  SellerPayoutResponse,
} from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormField,
  Input,
  Label,
  Money,
  PageHeader,
  Skeleton,
} from '@sudosos/ui';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../layouts/BackofficeBreadcrumb';
import type { BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import {
  formatDateTime,
  formatSellerPayoutNumber,
  REFERENCE_MAX_LENGTH,
  type CreateSettlementFieldErrors,
  type SellerPayoutErrorKey,
} from '../hooks/seller-settlements.pure';
import { SalesActivityDayStrip } from './SalesActivityDayStrip';
import { SalesReportBreakdown } from './SalesReportBreakdown';
import { SettlementDayInput } from './SettlementDayInput';

export type PeriodPreset = 'lastMonth' | 'month' | 'sinceLast' | 'custom';

export interface CreateSellerSettlementContentProps {
  organId?: number;
  organInactive?: boolean;
  organBalanceCents?: number;
  showBalance: boolean;
  lastActivePayout?: SellerPayoutResponse;
  organPicker: ReactNode;
  preset: PeriodPreset;
  selectedMonth: string;
  fromDay: string;
  tillDay: string;
  clampedToNow: boolean;
  salesDays: readonly SalesDayResponse[];
  salesDaysLoading: boolean;
  overlaps: readonly SellerPayoutResponse[];
  previewReport?: ReportResponse;
  previewLoading: boolean;
  reference: string;
  fieldErrors: CreateSettlementFieldErrors;
  submitError: SellerPayoutErrorKey | null;
  submitting: boolean;
  onPresetChange: (preset: PeriodPreset) => void;
  onMonthChange: (month: string) => void;
  onFromDayChange: (day: string) => void;
  onTillDayChange: (day: string) => void;
  onSelectActivityDay: (day: string) => void;
  onReferenceChange: (value: string) => void;
  onSubmit: () => void;
}

export function CreateSellerSettlementContent({
  organId,
  organInactive = false,
  organBalanceCents,
  showBalance,
  lastActivePayout,
  organPicker,
  preset,
  selectedMonth,
  fromDay,
  tillDay,
  clampedToNow,
  salesDays,
  salesDaysLoading,
  overlaps,
  previewReport,
  previewLoading,
  reference,
  fieldErrors,
  submitError,
  submitting,
  onPresetChange,
  onMonthChange,
  onFromDayChange,
  onTillDayChange,
  onSelectActivityDay,
  onReferenceChange,
  onSubmit,
}: CreateSellerSettlementContentProps) {
  const id = useId();
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });
  const locale = i18n.language === 'nl' ? 'nl-NL' : 'en-NL';
  const fallbackCrumb: BreadcrumbCrumb = { label: t('title'), to: '/seller-settlements' };

  const overlapRefs = overlaps
    .map((p) => `${formatSellerPayoutNumber(p.id)} (${p.reference})`)
    .join(', ');

  return (
    <div className="grid gap-6" data-testid="create-seller-settlement-view">
      <div className="grid gap-2">
        <BackofficeBreadcrumb current={t('newTitle')} fallback={fallbackCrumb} />
        <PageHeader title={t('newTitle')} />
      </div>

      {submitError ? (
        <Alert role="alert" variant="destructive">
          {t(`errors.${submitError}`)}
        </Alert>
      ) : null}

      <form
        className="grid gap-6"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <Card>
          <CardHeader>
            <CardTitle>{t('create.organCard')}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5 pt-0">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,24rem)_1fr] sm:items-end">
              <div className="grid gap-1.5">
                {organPicker}
                {fieldErrors.organ ? (
                  <p className="text-xs text-destructive" role="alert">
                    {t(`create.validation.${fieldErrors.organ}`)}
                  </p>
                ) : null}
              </div>

              {organId !== undefined ? (
                <div className="flex flex-wrap items-center gap-3 pb-1 text-sm">
                  {organInactive ? (
                    <Badge variant="neutral">{t('create.inactiveBadge')}</Badge>
                  ) : null}
                  {showBalance && organBalanceCents !== undefined ? (
                    <span className="text-muted-foreground">
                      {t('create.currentBalance')}:{' '}
                      <strong className="text-foreground">
                        <Money cents={organBalanceCents} locale={locale} />
                      </strong>
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>

            {organId !== undefined ? (
              <p className="text-xs text-muted-foreground">
                {lastActivePayout
                  ? t('create.lastSettlement', {
                      reference: lastActivePayout.reference,
                      endDate: formatDateTime(lastActivePayout.endDate, locale),
                    })
                  : t('create.noPriorSettlement')}
              </p>
            ) : null}

            <div className="grid gap-3 border-t border-border pt-4">
              <div
                aria-label={t('create.presetsLabel')}
                className="flex flex-wrap gap-2"
                role="group"
              >
                <Button
                  aria-pressed={preset === 'lastMonth'}
                  onClick={() => onPresetChange('lastMonth')}
                  size="sm"
                  type="button"
                  variant={preset === 'lastMonth' ? 'primary' : 'outline'}
                >
                  {t('create.presetLastMonth')}
                </Button>
                <Button
                  aria-pressed={preset === 'month'}
                  onClick={() => onPresetChange('month')}
                  size="sm"
                  type="button"
                  variant={preset === 'month' ? 'primary' : 'outline'}
                >
                  {t('create.presetMonth')}
                </Button>
                {lastActivePayout ? (
                  <Button
                    aria-pressed={preset === 'sinceLast'}
                    onClick={() => onPresetChange('sinceLast')}
                    size="sm"
                    type="button"
                    variant={preset === 'sinceLast' ? 'primary' : 'outline'}
                  >
                    {t('create.presetSinceLast')}
                  </Button>
                ) : null}
                <Button
                  aria-pressed={preset === 'custom'}
                  onClick={() => onPresetChange('custom')}
                  size="sm"
                  type="button"
                  variant={preset === 'custom' ? 'primary' : 'outline'}
                >
                  {t('create.presetCustom')}
                </Button>
              </div>

              {preset === 'month' || preset === 'lastMonth' ? (
                <div className="max-w-xs">
                  <Label htmlFor={`${id}-month`}>{t('create.monthLabel')}</Label>
                  <Input
                    className="mt-1.5"
                    id={`${id}-month`}
                    onChange={(event) => onMonthChange(event.target.value)}
                    type="month"
                    value={selectedMonth}
                  />
                </div>
              ) : (
                <div className="grid max-w-md grid-cols-1 gap-3 sm:grid-cols-2">
                  <SettlementDayInput
                    id={`${id}-from-day`}
                    label={t('create.fromDayLabel')}
                    onCommit={onFromDayChange}
                    value={fromDay}
                  />
                  <SettlementDayInput
                    id={`${id}-till-day`}
                    label={t('create.tillDayLabel')}
                    onCommit={onTillDayChange}
                    value={tillDay}
                  />
                </div>
              )}

              {clampedToNow ? (
                <p className="text-xs text-muted-foreground">{t('create.clampedToNow')}</p>
              ) : null}

              {organId !== undefined ? (
                <SalesActivityDayStrip
                  days={salesDays}
                  loading={salesDaysLoading}
                  locale={locale}
                  onSelectDay={onSelectActivityDay}
                  selectedFromDay={fromDay}
                  selectedTillDay={tillDay}
                />
              ) : null}

              {overlaps.length > 0 ? (
                <Alert role="alert" variant="warning">
                  {t('create.overlapWarning', { references: overlapRefs })}
                </Alert>
              ) : null}

              {fieldErrors.period ? (
                <p className="text-xs text-destructive" role="alert">
                  {t(`create.validation.${fieldErrors.period}`)}
                </p>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('create.previewCard')}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5 pt-0">
            <FormField
              error={
                fieldErrors.reference
                  ? t(`create.validation.${fieldErrors.reference}`)
                  : undefined
              }
              id={`${id}-reference`}
              label={t('create.referenceLabel')}
            >
              <Input
                maxLength={REFERENCE_MAX_LENGTH}
                onChange={(event) => onReferenceChange(event.target.value)}
                placeholder={t('create.referencePlaceholder')}
                value={reference}
              />
            </FormField>

            {organId === undefined ? (
              <p className="text-sm text-muted-foreground">{t('create.previewIdle')}</p>
            ) : previewLoading ? (
              <div className="grid gap-3" data-testid="settlement-preview-loading">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-28 w-full" />
              </div>
            ) : previewReport ? (
              previewReport.totalInclVat.amount === 0 ? (
                <Alert variant="warning">{t('create.previewZero')}</Alert>
              ) : (
                <SalesReportBreakdown locale={locale} report={previewReport} />
              )
            ) : null}

            {fieldErrors.amount ? (
              <p className="text-xs text-destructive" role="alert">
                {t(`create.validation.${fieldErrors.amount}`)}
              </p>
            ) : null}

            <Alert variant="info">{t('create.sepaNotice')}</Alert>

            <div className="flex justify-end">
              <Button disabled={submitting} type="submit" variant="primary">
                {submitting ? t('actions.creating') : t('actions.createSettlement')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
