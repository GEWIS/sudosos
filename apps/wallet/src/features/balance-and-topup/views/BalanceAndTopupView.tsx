import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@sudosos/ui';

export function BalanceAndTopupView() {
  const { t } = useTranslation();

  return (
    <Card>
      <CardHeader>
        <CardTitle level={1}>{t('balance-and-topup.title')}</CardTitle>
        <CardDescription>{t('balance-and-topup.subtitle')}</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">Wave 0 wallet shell ready.</p>
      </CardContent>
    </Card>
  );
}
