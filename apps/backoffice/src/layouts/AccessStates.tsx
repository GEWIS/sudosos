import { Button, Card, CardContent, CardHeader, CardTitle, PageHeader, SeasonalStage, Skeleton } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export function BackofficeHydratingState() {
  const { t } = useTranslation();

  return (
    <div className="flex flex-1">
      <div
        aria-hidden="true"
        className="hidden w-64 shrink-0 flex-col justify-between border-r border-border bg-card p-4 lg:flex"
        data-testid="backoffice-sidebar-skeleton"
      >
        <div className="flex flex-col gap-3">
          <Skeleton className="h-9 w-full rounded-lg" />
          <Skeleton className="mt-3 h-3 w-24" />
          <Skeleton className="h-8 w-full rounded-lg" />
          <Skeleton className="h-8 w-4/5 rounded-lg" />
        </div>
        <Skeleton className="h-9 w-full rounded-lg" />
      </div>
      <SeasonalStage>
        <main className="mx-auto flex w-full max-w-[90rem] flex-1 flex-col gap-6 px-4 py-6 lg:px-8">
          <PageHeader title={t('shell.title')} />
          <Card className="min-h-48" data-testid="backoffice-loading-card">
            <CardHeader>
              <Skeleton className="h-[1.125rem] w-40" data-testid="backoffice-loading-skeleton" />
            </CardHeader>
            <CardContent className="flex flex-col items-start gap-4">
              <p className="text-sm text-muted-foreground" role="status">
                {t('shell.states.loading')}
              </p>
              <Skeleton className="h-10 w-32 rounded-lg" />
            </CardContent>
          </Card>
        </main>
      </SeasonalStage>
    </div>
  );
}

export interface BackofficeAccessUnknownStateProps {
  onRetry: () => void;
  onSignOut: () => void;
}

export function BackofficeAccessUnknownState({
  onRetry,
  onSignOut,
}: BackofficeAccessUnknownStateProps) {
  const { t } = useTranslation();

  return (
    <SeasonalStage>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-6">
        <Card>
          <CardHeader>
            <CardTitle level={1}>{t('shell.states.accessUnknownTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">{t('shell.states.accessUnknownBody')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={onRetry}>{t('app.retry')}</Button>
              <Button asChild variant="outline">
                <a href="/">{t('shell.goToWallet')}</a>
              </Button>
              <Button onClick={onSignOut} variant="ghost">
                {t('app.signOut')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>
    </SeasonalStage>
  );
}

export interface BackofficeNoAccessStateProps {
  onSignOut: () => void;
}

export function BackofficeNoAccessState({ onSignOut }: BackofficeNoAccessStateProps) {
  const { t } = useTranslation();

  return (
    <SeasonalStage>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-6">
        <Card>
          <CardHeader>
            <CardTitle level={1}>{t('shell.states.noAccessTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">{t('shell.states.noAccessBody')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild>
                <a href="/">{t('shell.goToWallet')}</a>
              </Button>
              <Button onClick={onSignOut} variant="outline">
                {t('app.signOut')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>
    </SeasonalStage>
  );
}
