import { useAuthTranslation } from '@sudosos/auth';
import { Card, CardContent, CardHeader, CardTitle } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export function GewiswebCallbackCard({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle level={1}>{t('session.gewisweb.title')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  );
}

export function GewiswebCallbackPending() {
  const t = useAuthTranslation();
  return (
    <GewiswebCallbackCard>
      <p className="text-sm text-muted-foreground">{t('gewisweb.signingIn')}</p>
    </GewiswebCallbackCard>
  );
}
