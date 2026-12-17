import { Button, Card, CardTitle, Skeleton } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Trans, useTranslation } from 'react-i18next';
import { contactAddresses } from '../../../lib/contact-addresses';
import { formatLongDate, type TosAcceptance } from '../hooks/profile-sections.pure';
import { ConsentSwitch, type ConsentSwitchProps } from './ConsentSwitch';
import { ExternalLink, MailLink } from './MailLink';
import { profileCardClass, textLinkClass } from './profile-styles';

export const PRIVACY_STATEMENT_URL = 'https://gewis.nl/association/regulations/privacy-statement';

export interface PrivacyCardProps {
  terms: { state: 'loading' } | { state: 'failed' } | { state: 'ready'; acceptance: TosAcceptance } | null;
  consent?: ConsentSwitchProps | null;
  onRetry: () => void;
}

export function PrivacyCard({ terms, consent, onRetry }: PrivacyCardProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const { privacy } = contactAddresses();

  return (
    <Card className={profileCardClass}>
      <CardTitle>{t('privacy.title')}</CardTitle>
      {consent ? <ConsentSwitch {...consent} /> : null}
      <p className="leading-6">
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
      {terms ? <TermsLine terms={terms} onRetry={onRetry} /> : null}
    </Card>
  );
}

function TermsLine({ terms, onRetry }: { terms: NonNullable<PrivacyCardProps['terms']>; onRetry: () => void }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <div className="grid justify-items-start text-sm leading-5 text-muted-foreground">
      {terms.state === 'loading' ? (
        <div className="grid w-full gap-1 py-0.5 sm:gap-0">
          <Skeleton className="h-4 w-72 max-w-full" />
          <Skeleton className="h-4 w-24 sm:hidden" />
        </div>
      ) : terms.state === 'failed' ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-destructive">{t('privacy.termsFailed')}</p>
          <Button className="h-11" variant="outline" onClick={onRetry}>
            {t('retry')}
          </Button>
        </div>
      ) : (
        <p>
          {t('privacy.terms', {
            version: terms.acceptance.versionNumber,
            date: formatLongDate(terms.acceptance.acceptedAt, i18n.language),
          })}
        </p>
      )}
      <Link className={`${textLinkClass} inline-flex min-h-11 items-center`} to="/terms">
        {t('privacy.readTerms')}
      </Link>
    </div>
  );
}
