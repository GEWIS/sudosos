import { useTranslation } from 'react-i18next';
import { useSession } from '@sudosos/api';
import { Card, CardDescription, CardHeader, CardTitle, PageHeader } from '@sudosos/ui';

export function BalanceAndTopupView() {
  const { t } = useTranslation();

  const name = useSession().user?.firstName?.trim();
  return (
    <div className="mx-auto grid w-full max-w-[30rem] min-w-0 gap-4 sm:gap-5">
      <PageHeader
        className="min-w-0 [&>div]:min-w-0 [&_h1]:font-medium [&_h1]:[overflow-wrap:anywhere]"
        title={name ? t('balance-and-topup.welcome', { name }) : t('balance-and-topup.welcomeFallback')}
      />
      <Card>
        <CardHeader>
          <CardTitle>{t('balance-and-topup.title')}</CardTitle>
          <CardDescription>{t('balance-and-topup.subtitle')}</CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
