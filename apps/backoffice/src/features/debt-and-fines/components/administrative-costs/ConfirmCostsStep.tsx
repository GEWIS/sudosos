import { Alert, Button, Card, CardContent, CardHeader, CardTitle, formatMoney } from '@sudosos/ui';
import { ArrowLeft, BellRing, HandCoins } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CostsPlan } from '../../hooks/administrative-costs.pure';
import { moneyLocale, type DebtErrorKey } from '../../hooks/debt.pure';
import { ActionNotice } from '../shared/ActionNotice';

export interface ConfirmCostsStepProps {
  plan: CostsPlan;
  busy: boolean;
  error: DebtErrorKey | null;
  onBack: () => void;
  onConfirm: () => void;
}

export function ConfirmCostsStep({ plan, busy, error, onBack, onConfirm }: ConfirmCostsStepProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const locale = moneyLocale(i18n.language);
  const notifyCount = plan.notificationUserIds.length;
  const handoutCount = plan.handoutUserIds.length;
  const nobody = notifyCount + handoutCount === 0;
  const notify =
    notifyCount === 0
      ? t('administrativeCosts.confirm.notifyNobody')
      : t('administrativeCosts.confirm.notify', { count: notifyCount });
  const handOut =
    handoutCount === 0
      ? t('administrativeCosts.confirm.handOutNobody')
      : t('administrativeCosts.confirm.handOut', {
          count: handoutCount,
          amount: formatMoney(plan.totalCents, locale),
        });
  const points = [
    ...(notifyCount > 0
      ? [
          t('administrativeCosts.confirm.announces'),
          t('administrativeCosts.confirm.notificationIsFree'),
        ]
      : []),
    ...(handoutCount > 0
      ? [
          t('administrativeCosts.confirm.capped', { fee: formatMoney(plan.feeCents, locale) }),
          t('administrativeCosts.confirm.yearly'),
        ]
      : []),
    t('administrativeCosts.confirm.emails'),
    t('administrativeCosts.confirm.skipped'),
  ];
  const submit =
    notifyCount === 0
      ? t('administrativeCosts.handout.action')
      : handoutCount === 0
        ? t('administrativeCosts.notification.action')
        : t('administrativeCosts.confirm.submit');
  const Icon = handoutCount === 0 && notifyCount > 0 ? BellRing : HandCoins;

  return (
    <Card className="mx-auto w-full max-w-2xl" data-testid="administrative-costs-confirm">
      <CardHeader>
        <CardTitle>{t('administrativeCosts.confirm.title')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-xl font-semibold tabular-nums">
          {t('administrativeCosts.confirm.sentence', { notify, handOut })}
        </p>
        {nobody ? (
          <Alert variant="warning">{t('administrativeCosts.confirm.nobody')}</Alert>
        ) : (
          <ActionNotice points={points} />
        )}
        {error === 'network' ? (
          <Alert
            role="alert"
            title={t('administrativeCosts.confirm.unknownTitle')}
            variant="warning"
          >
            {t('administrativeCosts.confirm.unknown')}
          </Alert>
        ) : error ? (
          <Alert title={t('administrativeCosts.confirm.refusedTitle')} variant="destructive">
            {error === 'validation'
              ? t('administrativeCosts.confirm.validation')
              : t(`errors.${error}`)}
          </Alert>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button disabled={busy} onClick={onBack} variant="outline">
            <ArrowLeft aria-hidden="true" className="size-4" />
            {t('common.wizard.back')}
          </Button>
          <Button disabled={busy || nobody} onClick={onConfirm}>
            <Icon aria-hidden="true" className="size-4" />
            {busy ? t('common.working') : submit}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
