import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@sudosos/ui';

export function BalanceAndTopupView() {
  const { t } = useTranslation();

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('balance-and-topup.title')}</CardTitle>
          <CardDescription>{t('balance-and-topup.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Wave 0 wallet shell ready.</p>
        </CardContent>
      </Card>
    </main>
  );
}
