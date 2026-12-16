import { useSession } from '@sudosos/api';
import { Button, Card, CardContent, PageHeader } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

/** Read-only profile from the session. The `wallet/account` slice adds editing and settings. */
export function ProfileView() {
  const { t } = useTranslation();
  const { user } = useSession();
  if (!user) return null;
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ');
  const betaEnabled = document.cookie.split(';').some((cookie) => cookie.trim() === 'X-Beta-Enabled=true');
  const rows = [
    { label: t('account.name'), value: name },
    { label: t('account.nickname'), value: user.nickname },
    { label: t('account.email'), value: user.email },
  ].filter((row) => row.value);

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <PageHeader title={t('account.title')} />
      <Card>
        <CardContent className="pt-6">
          <dl className="grid gap-4 sm:grid-cols-[10rem_1fr]">
            {rows.map((row) => (
              <div className="contents" key={row.label}>
                <dt className="text-sm text-muted-foreground">{row.label}</dt>
                <dd className="font-medium break-words">{row.value}</dd>
              </div>
            ))}
            {import.meta.env.VITE_WALLET_TRIAL === 'true' && (
              <div className="contents">
                <dt className="self-center text-sm text-muted-foreground">{t('account.version')}</dt>
                <dd>
                  <Button asChild variant="outline">
                    <a href={betaEnabled ? '/disable-beta' : '/enable-beta'}>
                      {betaEnabled ? t('account.disableBeta') : t('account.enableBeta')}
                    </a>
                  </Button>
                </dd>
              </div>
            )}
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
