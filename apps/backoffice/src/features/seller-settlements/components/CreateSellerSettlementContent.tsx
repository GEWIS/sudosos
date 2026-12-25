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
  cn,
  FormField,
  Input,
  Money,
  PageHeader,
  Skeleton,
} from '@sudosos/ui';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../layouts/BackofficeBreadcrumb';
import type { BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import {
  formatSellerPayoutNumber,
  formatSettlementPeriod,
  REFERENCE_MAX_LENGTH,
  type CreateSettlementFieldErrors,
  type SellerPayoutErrorKey,
  type SettlementWindow,
} from '../hooks/seller-settlements.pure';
import { SalesReportBreakdown } from './SalesReportBreakdown';
import { UnsettledDays } from './UnsettledDays';

export interface CreateSellerSettlementContentProps {
  organId?: number;
  organInactive?: boolean;
  organBalanceCents?: number;
  showBalance: boolean;
  organPicker: ReactNode;
  unsettledDays: readonly SalesDayResponse[];
  unsettledDaysLoading: boolean;
  unsettledDaysFailed: boolean;
  fromDay: string;
  tillDay: string;
  period?: SettlementWindow;
  overlaps: readonly SellerPayoutResponse[];
  previewReport?: ReportResponse;
  previewLoading: boolean;
  reference: string;
  fieldErrors: CreateSettlementFieldErrors;
  submitError: SellerPayoutErrorKey | null;
  submitting: boolean;
  onSelectDay: (day: string) => void;
  onSelectMonth: (month: string) => void;
  onRetryDays: () => void;
  onReferenceChange: (value: string) => void;
  onSubmit: () => void;
}

const FITTED_CARD = 'flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden';
const FITTED_HEADER =
  'shrink-0 flex-row flex-wrap items-center justify-between gap-x-3 pt-5 pb-4';

export function CreateSellerSettlementContent({
  organId,
  organInactive = false,
  organBalanceCents,
  showBalance,
  organPicker,
  unsettledDays,
  unsettledDaysLoading,
  unsettledDaysFailed,
  fromDay,
  tillDay,
  period,
  overlaps,
  previewReport,
  previewLoading,
  reference,
  fieldErrors,
  submitError,
  submitting,
  onSelectDay,
  onSelectMonth,
  onRetryDays,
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
    <div
      className="flex flex-col gap-4 lg:min-h-0 lg:flex-1"
      data-testid="create-seller-settlement-view"
      data-viewport-fit=""
    >
      <div className="grid shrink-0 gap-2">
        <BackofficeBreadcrumb current={t('newTitle')} fallback={fallbackCrumb} />
        <PageHeader title={t('newTitle')} />
      </div>

      {submitError ? (
        <Alert className="shrink-0" role="alert" variant="destructive">
          {t(`errors.${submitError}`)}
        </Alert>
      ) : null}

      <form
        className="grid gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <Card className={FITTED_CARD} data-testid="settlement-period-card">
          <CardHeader className={FITTED_HEADER}>
            <CardTitle>{t('create.organCard')}</CardTitle>
            {organId !== undefined ? (
              <div className="-my-1 flex flex-wrap items-center gap-x-3 text-sm">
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
          </CardHeader>
          <CardContent
            className={cn(
              'flex flex-col gap-4 px-0 lg:min-h-0 lg:flex-1',
              organId !== undefined && 'pb-0',
            )}
          >
            <div className="grid shrink-0 gap-3 px-6">
              <div className="grid gap-1.5">
                {organPicker}
                {fieldErrors.organ ? (
                  <p className="text-xs text-destructive" role="alert">
                    {t(`create.validation.${fieldErrors.organ}`)}
                  </p>
                ) : null}
              </div>

              {organId !== undefined ? (
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <h3 className="text-sm font-medium text-foreground">
                    {t('create.unsettledTitle')}
                  </h3>
                  <p className="text-xs text-muted-foreground">{t('create.unsettledHint')}</p>
                </div>
              ) : null}

              {overlaps.length > 0 ? (
                <Alert className="py-2.5 text-xs" role="alert" variant="warning">
                  {t('create.overlapWarning', { references: overlapRefs })}
                </Alert>
              ) : null}

              {fieldErrors.period ? (
                <p className="text-xs text-destructive" role="alert">
                  {t(`create.validation.${fieldErrors.period}`)}
                </p>
              ) : null}
            </div>

            {organId !== undefined ? (
              <div
                className="@container relative border-t border-border px-6 pt-3 pb-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
                data-testid="unsettled-days-scroll"
              >
                <UnsettledDays
                  days={unsettledDays}
                  failed={unsettledDaysFailed}
                  loading={unsettledDaysLoading}
                  locale={locale}
                  onRetry={onRetryDays}
                  onSelectDay={onSelectDay}
                  onSelectMonth={onSelectMonth}
                  selectedFromDay={fromDay}
                  selectedTillDay={tillDay}
                />
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className={FITTED_CARD} data-testid="settlement-preview-card">
          <CardHeader className={FITTED_HEADER}>
            <CardTitle>{t('create.previewCard')}</CardTitle>
            {period ? (
              <span className="-my-1 text-sm text-muted-foreground" data-testid="settlement-period">
                {formatSettlementPeriod(period.startDate, period.endDate, locale)}
              </span>
            ) : null}
          </CardHeader>
          <CardContent className="relative grid content-start gap-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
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

            {!period ? (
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
                <div>
                  <SalesReportBreakdown locale={locale} report={previewReport} />
                </div>
              )
            ) : null}
          </CardContent>

          <div className="grid shrink-0 gap-4 border-t border-border px-6 py-4">
            {fieldErrors.amount ? (
              <p className="text-xs text-destructive" role="alert">
                {t(`create.validation.${fieldErrors.amount}`)}
              </p>
            ) : null}

            <div className="flex justify-end">
              <Button disabled={submitting} type="submit" variant="primary">
                {submitting ? t('actions.creating') : t('actions.createSettlement')}
              </Button>
            </div>
          </div>
        </Card>
      </form>
    </div>
  );
}
