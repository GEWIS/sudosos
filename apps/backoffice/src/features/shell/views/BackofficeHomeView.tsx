import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@sudosos/ui';

export function BackofficeHomeView() {
  const { t } = useTranslation();

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('shell.title')}</CardTitle>
          <CardDescription>{t('shell.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Wave 0 backoffice shell ready.</p>
        </CardContent>
      </Card>
    </main>
  );
}
