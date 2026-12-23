import { Alert, Button, Card, CardContent, CardHeader, CardTitle, formatMoney } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { BellRing } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CostsOutcome } from '../../hooks/administrative-costs.pure';
import { moneyLocale, type DebtErrorKey } from '../../hooks/debt.pure';

export interface CostsDoneStepProps {
  outcome: CostsOutcome;
  retrying: boolean;
  retryError: DebtErrorKey | null;
  onRetryNotifications: () => void;
}

function HandoutOutcome({ handout }: { handout: NonNullable<CostsOutcome['handout']> }) {
  const { t, i18n } = useTranslation(undefined, {
    keyPrefix: 'debt-and-fines.administrativeCosts.handout',
  });
  const { handedOutCount, skippedCount, totalCents } = handout;
  return (
    <Alert
      title={
        handedOutCount === 0
          ? t('noneHandedOut')
          : t('done', {
              count: handedOutCount,
              total: formatMoney(totalCents, moneyLocale(i18n.language)),
            })
      }
      variant={handedOutCount === 0 ? 'warning' : 'success'}
    >
      {skippedCount > 0 ? t('skipped', { count: skippedCount }) : null}
    </Alert>
  );
}

function NotificationOutcome({
  notification,
  retrying,
  retryError,
  onRetry,
}: {
  notification: NonNullable<CostsOutcome['notification']>;
  retrying: boolean;
  retryError: DebtErrorKey | null;
  onRetry: () => void;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const { requestedIds, notNotifiedIds, failed } = notification;
  if (failed) {
    return (
      <Alert role="alert" title={t('administrativeCosts.notification.notSent')} variant="warning">
        <div className="grid justify-items-start gap-3">
          <p>{t('administrativeCosts.notification.unsent', { count: requestedIds.length })}</p>
          {retryError ? <p>{t(`errors.${retryError}`)}</p> : null}
          <Button disabled={retrying} onClick={onRetry} size="sm" variant="outline">
            <BellRing aria-hidden="true" className="size-3.5" />
            {t(retrying ? 'common.working' : 'administrativeCosts.notification.sendAgain')}
          </Button>
        </div>
      </Alert>
    );
  }
  if (notNotifiedIds === null) {
    return <Alert variant="warning">{t('administrativeCosts.notification.sentUnchecked')}</Alert>;
  }
  const missedCount = notNotifiedIds.length;
  if (missedCount === 0) {
    return <Alert title={t('administrativeCosts.notification.sent')} variant="success" />;
  }
  return (
    <Alert
      title={
        missedCount < requestedIds.length ? t('administrativeCosts.notification.sent') : undefined
      }
      variant="warning"
    >
      {t('administrativeCosts.notification.notEmailed', { count: missedCount })}
    </Alert>
  );
}

export function CostsDoneStep({
  outcome: { handout, notification },
  retrying,
  retryError,
  onRetryNotifications,
}: CostsDoneStepProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.administrativeCosts' });
  return (
    <Card className="mx-auto w-full max-w-2xl" data-testid="administrative-costs-done">
      <CardHeader>
        <CardTitle>{t('wizard.done')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {notification ? (
          <NotificationOutcome
            notification={notification}
            onRetry={onRetryNotifications}
            retryError={retryError}
            retrying={retrying}
          />
        ) : null}
        {handout ? <HandoutOutcome handout={handout} /> : null}
        <div className="flex justify-end">
          <Button asChild>
            <Link search={{ tab: 'administrative-costs' } as never} to="/debt-and-fines">
              {t('wizard.backToList')}
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
