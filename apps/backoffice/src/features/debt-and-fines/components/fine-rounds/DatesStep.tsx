import { DEBTOR_USER_TYPES } from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  FormField,
  Label,
  Skeleton,
} from '@sudosos/ui';
import { ArrowRight } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { DateField } from '../../../../lib/DateField';
import { formatDateTime, isoToAmsterdamLocal } from '../../hooks/debt.pure';
import {
  previousDateText,
  type FineRoundDatesDraft,
  type FineRoundDatesErrors,
} from '../../hooks/fine-round.pure';

export interface DatesStepProps {
  state: 'loading' | 'error' | 'loaded';
  newestRoundAt: string | null;
  openedAt: string;
  draft: FineRoundDatesDraft;
  errors: FineRoundDatesErrors;
  alreadyHandedOut: boolean;
  onChange: (draft: FineRoundDatesDraft) => void;
  onContinue: () => void;
  onRetry: () => void;
}

export function DatesStep({
  state,
  newestRoundAt,
  openedAt,
  draft,
  errors,
  alreadyHandedOut,
  onChange,
  onContinue,
  onRetry,
}: DatesStepProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const id = useId();
  const newestTime = formatDateTime(newestRoundAt, i18n.language);

  return (
    <>
      {alreadyHandedOut && state === 'loaded' ? (
        <Alert className="mx-auto w-full max-w-2xl" role="alert" variant="warning">
          {t('fineRounds.dates.alreadyHandedOut', { time: newestTime })}
        </Alert>
      ) : null}
      <Card className="mx-auto w-full max-w-2xl" data-testid="fine-round-dates">
        <CardHeader>
          <CardTitle>{t('fineRounds.dates.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          {state === 'error' ? (
            <div className="flex min-h-48 flex-col items-start gap-4">
              <Alert className="w-full" variant="destructive">
                {t('fineRounds.dates.failed')}
              </Alert>
              <Button onClick={onRetry} variant="outline">
                {t('common.retry')}
              </Button>
            </div>
          ) : (
            <form
              aria-busy={state === 'loading'}
              className="grid gap-6"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                onContinue();
              }}
            >
              <div className="grid items-start gap-4 sm:grid-cols-2">
                {state === 'loading' ? (
                  <div className="flex flex-col gap-1.5">
                    <Label asChild>
                      <span>{t('fineRounds.fields.referenceDate')}</span>
                    </Label>
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-4 w-3/4" />
                  </div>
                ) : (
                  <FormField
                    description={
                      newestRoundAt ? (
                        <span data-proof-mask="fixed">
                          {t('fineRounds.dates.afterRound', { time: newestTime })}
                        </span>
                      ) : (
                        t('fineRounds.dates.firstRound')
                      )
                    }
                    error={
                      errors.previousDate
                        ? t(`fineRounds.dates.errors.${errors.previousDate}`, { time: newestTime })
                        : undefined
                    }
                    id={`${id}-previous`}
                    label={t('fineRounds.fields.referenceDate')}
                  >
                    <DateField
                      data-proof-mask=""
                      label={t('fineRounds.fields.referenceDate')}
                      max={isoToAmsterdamLocal(openedAt)}
                      onValueChange={(previousDate) => onChange({ ...draft, previousDate })}
                      required
                      value={previousDateText(draft, newestRoundAt)}
                      withTime
                    />
                  </FormField>
                )}
                <FormField
                  description={t(
                    draft.measurementDate === null
                      ? 'fineRounds.dates.measuredNow'
                      : 'fineRounds.dates.measuredEarlier',
                  )}
                  error={
                    errors.measurementDate
                      ? t(`fineRounds.dates.measurementErrors.${errors.measurementDate}`)
                      : undefined
                  }
                  id={`${id}-measurement`}
                  label={t('fineRounds.fields.measurementDate')}
                  labelAction={
                    draft.measurementDate === null ? undefined : (
                      <Button
                        className="h-3.5 text-xs leading-none"
                        onClick={() => onChange({ ...draft, measurementDate: null })}
                        type="button"
                        variant="link"
                      >
                        {t('fineRounds.dates.useNow')}
                      </Button>
                    )
                  }
                >
                  <DateField
                    data-proof-mask=""
                    label={t('fineRounds.fields.measurementDate')}
                    max={isoToAmsterdamLocal(openedAt)}
                    onValueChange={(measurementDate) => onChange({ ...draft, measurementDate })}
                    required
                    value={draft.measurementDate ?? isoToAmsterdamLocal(openedAt)}
                    withTime
                  />
                </FormField>
              </div>
              <fieldset
                aria-describedby={errors.userTypes ? `${id}-types-error` : undefined}
                className="grid gap-3"
              >
                <legend className="mb-3 text-sm font-medium leading-none">
                  {t('fineRounds.dates.accountTypes')}
                </legend>
                {DEBTOR_USER_TYPES.map((type) => (
                  <div className="flex items-center gap-2" key={type}>
                    <Checkbox
                      checked={draft.userTypes.includes(type)}
                      id={`${id}-${type}`}
                      onCheckedChange={(checked) =>
                        onChange({
                          ...draft,
                          userTypes: DEBTOR_USER_TYPES.filter((candidate) =>
                            candidate === type
                              ? checked === true
                              : draft.userTypes.includes(candidate),
                          ),
                        })
                      }
                    />
                    <Label htmlFor={`${id}-${type}`}>{t(`fineRounds.dates.types.${type}`)}</Label>
                  </div>
                ))}
                {errors.userTypes ? (
                  <p className="text-xs text-destructive" id={`${id}-types-error`} role="alert">
                    {t('fineRounds.dates.errors.noTypes')}
                  </p>
                ) : null}
              </fieldset>
              <div className="flex justify-end">
                <Button disabled={state === 'loading'} type="submit">
                  {t('common.wizard.continue')}
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </>
  );
}
