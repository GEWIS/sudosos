import { useTranslation } from 'react-i18next';
import type { useRecentActivity } from '@sudosos/api';
import { Alert, Button, Card, CardTitle, Money } from '@sudosos/ui';
import { activityRow } from '../hooks/wallet.pure';

export function Activity({ id, activity }: { id: number; activity: ReturnType<typeof useRecentActivity> }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const { data, isError, refetch } = activity;
  const rows = data?.records.map((record) => activityRow(record, id));
  return (
    <Card className="grid min-w-0 gap-4 p-5 sm:p-8">
      <CardTitle className="text-lg font-semibold">{t('activity')}</CardTitle>
      {isError || rows?.includes(undefined) ? (
        <Alert variant="destructive" title={t('activityError')}>
          <Button variant="outline" onClick={() => refetch()}>
            {t('retryActivity')}
          </Button>
        </Alert>
      ) : null}
      {rows?.length === 0 ? <p className="text-muted-foreground">{t('empty')}</p> : null}
      <ul aria-label={t('activity')} className="divide-y divide-border">
        {rows?.map(
          (row, i) =>
            row && (
              <li
                className="flex items-center justify-between gap-2 py-3 text-[15px] first:pt-0 last:pb-0"
                key={i}
                data-transfer={row.transfer}
              >
                <div>
                  {t(row.label)}
                  {row.date ? (
                    <time dateTime={row.date} className="mt-1 block text-xs text-muted-foreground">
                      {new Date(row.date).toLocaleString(i18n.language, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </time>
                  ) : null}
                </div>
                <Money
                  className="whitespace-nowrap text-foreground"
                  variant="delta"
                  cents={row.cents}
                  locale={i18n.language}
                />
              </li>
            ),
        )}
      </ul>
    </Card>
  );
}
