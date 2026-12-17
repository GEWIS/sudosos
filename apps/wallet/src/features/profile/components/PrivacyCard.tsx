import { Button, Card, CardTitle, Skeleton } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Trans, useTranslation } from 'react-i18next';
import { contactAddresses } from '../../../lib/contact-addresses';
import { formatLongDate, type TosAcceptance } from '../hooks/profile-sections.pure';
import { ExternalLink, MailLink } from './MailLink';
import { profileCardClass, textLinkClass } from './profile-styles';

export const PRIVACY_STATEMENT_URL = 'https://gewis.nl/association/regulations/privacy-statement';

export interface PrivacyCardProps {
  terms: { state: 'loading' } | { state: 'failed' } | { state: 'ready'; acceptance: TosAcceptance } | null;
  onRetry: () => void;
}

export function PrivacyCard({ terms, onRetry }: PrivacyCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'profile' });
  const { privacy } = contactAddresses();

  return (
    <Card className={profileCardClass}>
      <CardTitle>{t('privacy.title')}</CardTitle>
      {terms ? (
        <div className="grid justify-items-start">
          {terms.state === 'loading' ? (
            <div className="grid w-full gap-1 py-0.5 sm:gap-0">
              <Skeleton className="h-5 w-72 max-w-full" />
              <Skeleton className="h-5 w-24 sm:hidden" />
            </div>
          ) : terms.state === 'failed' ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-sm leading-6 text-destructive">{t('privacy.termsFailed')}</p>
              <Button className="h-11" variant="outline" onClick={onRetry}>
                {t('retry')}
              </Button>
            </div>
          ) : (
            <p className="leading-6">
              {t('privacy.terms', {
                version: terms.acceptance.versionNumber,
                date: formatLongDate(terms.acceptance.acceptedAt, i18n.language),
              })}
            </p>
          )}
          <Link className={`${textLinkClass} inline-flex min-h-11 items-center text-sm`} to="/terms">
            {t('privacy.readTerms')}
          </Link>
        </div>
      ) : null}
      <p className="text-sm text-muted-foreground">
        <Trans
          t={t}
          i18nKey="privacy.data"
          values={{ email: privacy }}
          components={{
            mail: <MailLink email={privacy} />,
            statement: <ExternalLink href={PRIVACY_STATEMENT_URL} />,
          }}
        />
      </p>
    </Card>
  );
}
