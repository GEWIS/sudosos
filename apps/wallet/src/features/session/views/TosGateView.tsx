import { TermsOfServiceGate } from '@sudosos/auth';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export function TosGateView() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle level={1}>{t('session.tos.title')}</CardTitle>
        <CardDescription>{t('session.tos.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <TermsOfServiceGate />
      </CardContent>
    </Card>
  );
}
