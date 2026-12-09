import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@sudosos/ui';

export function CheckoutView() {
  const { t } = useTranslation();

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('checkout.title')}</CardTitle>
          <CardDescription>{t('checkout.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Wave 0 POS shell ready.</p>
        </CardContent>
      </Card>
    </main>
  );
}
