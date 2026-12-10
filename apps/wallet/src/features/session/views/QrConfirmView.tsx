import { QrConfirmPanel } from '@sudosos/auth';
import { Card, CardContent, CardHeader, CardTitle } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { createFeatureRouteApi } from '../../../route-trees';
import type { SessionRouter } from '../routes';

const qrConfirmRoute = createFeatureRouteApi<SessionRouter>()('/authenticated/auth/qr/confirm');

export function QrConfirmView() {
  const { t } = useTranslation();
  const { sessionId } = qrConfirmRoute.useSearch();
  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle level={1}>{t('session.qr.title')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <QrConfirmPanel key={sessionId} sessionId={sessionId} />
      </CardContent>
    </Card>
  );
}
