import { Alert, Button, Card, CardContent, CardHeader, CardTitle, formatMoney } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, Gavel } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDateTime, moneyLocale, type DebtErrorKey } from '../../hooks/debt.pure';
import type { FineRoundPlan } from '../../hooks/fine-round.pure';
import { ActionNotice } from '../shared/ActionNotice';

export type HandOutFailure = { type: 'unknown' } | { type: 'refused'; reason: DebtErrorKey };

export interface ConfirmStepProps {
  plan: FineRoundPlan;
  previousDate: string;
  measurementDate: string | null;
  busy: boolean;
  failure: HandOutFailure | null;
  onBack: () => void;
  onConfirm: () => void;
}

export function ConfirmStep({
  plan,
  previousDate,
  measurementDate,
  busy,
  failure,
  onBack,
  onConfirm,
}: ConfirmStepProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const fineCount = plan.fineUserIds.length;
  const warnCount = plan.warnUserIds.length;
  const fine =
    fineCount === 0
      ? t('fineRounds.confirm.fineNobody')
      : t('fineRounds.confirm.fine', {
          count: fineCount,
          amount: formatMoney(plan.totalCents, moneyLocale(i18n.language)),
        });
  const warn =
    warnCount === 0
      ? t('fineRounds.confirm.warnNobody')
      : t('fineRounds.confirm.warn', { count: warnCount });
  const points = [
    t(measurementDate === null ? 'fineRounds.confirm.period' : 'fineRounds.confirm.measured', {
      time: formatDateTime(previousDate, i18n.language),
      measured: formatDateTime(measurementDate, i18n.language),
    }),
    ...(measurementDate === null ? [] : [t('fineRounds.confirm.nextRound')]),
    ...(fineCount > 0 ? [t('fineRounds.confirm.money')] : []),
    ...(fineCount + warnCount > 0
      ? [t('fineRounds.confirm.emails'), t('fineRounds.confirm.paid')]
      : []),
    ...(fineCount === 0 ? [t('fineRounds.confirm.stillRecorded')] : []),
  ];

  return (
    <Card className="mx-auto w-full max-w-2xl" data-testid="fine-round-confirm">
      <CardHeader>
        <CardTitle>{t('fineRounds.confirm.title')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-xl font-semibold tabular-nums">
          {t('fineRounds.confirm.sentence', { fine, warn })}
        </p>
        <ActionNotice points={points} />
        {failure?.type === 'refused' ? (
          <Alert title={t('fineRounds.confirm.refusedTitle')} variant="destructive">
            {failure.reason === 'validation'
              ? t('fineRounds.confirm.validation')
              : t(`errors.${failure.reason}`)}
          </Alert>
        ) : null}
        {failure?.type === 'unknown' ? (
          <Alert role="alert" title={t('fineRounds.confirm.unknownTitle')} variant="warning">
            {t('fineRounds.confirm.unknown')}{' '}
            <Link
              className="font-medium text-accent-text underline underline-offset-4"
              ignoreBlocker
              search={{ tab: 'rounds' } as never}
              to="/debt-and-fines"
            >
              {t('fineRounds.confirm.checkRounds')}
            </Link>
          </Alert>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button disabled={busy} onClick={onBack} variant="outline">
            <ArrowLeft aria-hidden="true" className="size-4" />
            {t('common.wizard.back')}
          </Button>
          <Button disabled={busy} onClick={onConfirm}>
            <Gavel aria-hidden="true" className="size-4" />
            {busy ? t('common.working') : t('fineRounds.confirm.submit')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
