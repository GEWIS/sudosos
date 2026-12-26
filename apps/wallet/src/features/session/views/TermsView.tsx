import { useLatestTermsOfService } from '@sudosos/api';
import { useAuthTranslation } from '@sudosos/auth';
import { Alert, Button, DocumentTitle, Markdown, PageHeader } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

export function TermsView() {
  const { t } = useTranslation();
  const authT = useAuthTranslation();
  const terms = useLatestTermsOfService();
  return (
    <div className="flex flex-col gap-6">
      <DocumentTitle name={t('session.terms.title')} />
      <PageHeader title={t('session.terms.title')} />
      <div className="flex flex-col gap-4">
        {terms.isPending ? <p className="text-sm text-muted-foreground">{t('app.loading')}</p> : null}
        {terms.isError ? <Alert variant="destructive">{authT('tos.loadFailed')}</Alert> : null}
        {terms.data ? (
          <>
            <p className="text-xs text-muted-foreground">
              {authT('tos.version', { version: terms.data.versionNumber })}
            </p>
            <Markdown headingLevel={2} loadingLabel={t('app.loading')} source={terms.data.content} />
          </>
        ) : null}
        <Button asChild className="self-start" variant="link">
          <Link to="/login">{t('session.login.back')}</Link>
        </Button>
      </div>
    </div>
  );
}
