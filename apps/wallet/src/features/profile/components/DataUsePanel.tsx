import { Alert, Button, cn, Skeleton } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { LoaderCircle } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { contactAddresses } from '../../../lib/contact-addresses';
import { formatLongDate, type TosAcceptance } from '../hooks/profile-sections.pure';
import type { DataExportControl } from '../hooks/useDataExport';
import { ConsentSwitch, type ConsentSwitchProps } from './ConsentSwitch';
import { ExternalLink, MailLink } from './MailLink';
import { textLinkClass } from './profile-styles';

export const PRIVACY_STATEMENT_URL = 'https://gewis.nl/association/regulations/privacy-statement';

export type TermsState = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; acceptance: TosAcceptance };
export type DataExportProps = { state: 'loading' } | ({ state: 'ready' } & DataExportControl);

export interface DataUsePanelProps {
  terms: TermsState | null;
  consent: ConsentSwitchProps | null;
  dataExport: DataExportProps | null;
  payouts: boolean;
  onRetryTerms: () => void;
}

export function DataUsePanel({ terms, consent, dataExport, payouts, onRetryTerms }: DataUsePanelProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const { privacy } = contactAddresses();
  const payoutLink = payouts ? (
    <>
      {' '}
      <Link className={textLinkClass} to="/payouts">
        {t('privacy.requestPayout')}
      </Link>
    </>
  ) : null;

  return (
    <div className="grid gap-4">
      {consent ? <ConsentSwitch {...consent} /> : null}
      <div className={cn('grid justify-items-start gap-3', consent && 'border-t border-border pt-4')}>
        <div className="grid gap-1">
          <p className="font-medium">{t('privacy.yourData')}</p>
          <p className="leading-6">
            {dataExport ? (
              t('privacy.exportDescription')
            ) : (
              <>
                <Trans
                  t={t}
                  i18nKey="privacy.data"
                  values={{ email: privacy }}
                  components={{ mail: <MailLink email={privacy} /> }}
                />
                {payoutLink}
              </>
            )}
          </p>
        </div>
        {dataExport ? <DataExportAction dataExport={dataExport} /> : null}
        {dataExport ? (
          <p className="leading-6">
            <Trans
              t={t}
              i18nKey="privacy.closeAccount"
              values={{ email: privacy }}
              components={{ mail: <MailLink email={privacy} /> }}
            />
            {payoutLink}
          </p>
        ) : null}
      </div>
      <div className="grid justify-items-start text-sm leading-5 text-muted-foreground">
        {terms ? <TermsLine terms={terms} onRetry={onRetryTerms} /> : null}
        <div className="flex flex-wrap gap-x-5">
          {terms ? (
            <Link className={`${textLinkClass} inline-flex min-h-11 items-center`} to="/terms">
              {t('privacy.readTerms')}
            </Link>
          ) : null}
          <ExternalLink className="inline-flex min-h-11 items-center" href={PRIVACY_STATEMENT_URL}>
            {t('privacy.statement')}
          </ExternalLink>
        </div>
      </div>
    </div>
  );
}

function DataExportAction({ dataExport }: { dataExport: DataExportProps }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  if (dataExport.state === 'loading') {
    return (
      <Button className="h-11" disabled variant="outline">
        {t('privacy.downloadData')}
      </Button>
    );
  }
  return (
    <div className="w-full">
      <Button
        aria-busy={dataExport.pending || undefined}
        aria-disabled={dataExport.pending || undefined}
        className="h-11 aria-disabled:pointer-events-none aria-disabled:opacity-50"
        onClick={dataExport.pending ? undefined : dataExport.onDownload}
        variant="outline"
      >
        {dataExport.pending ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : null}
        {t('privacy.downloadData')}
      </Button>
      {dataExport.failed ? (
        <Alert className="mt-3" variant="destructive">
          {t('privacy.exportFailed')}
        </Alert>
      ) : null}
      <div role="status">
        {dataExport.downloaded ? (
          <Alert className="mt-3" role="none" variant="success">
            {t('privacy.exportDownloaded')}
          </Alert>
        ) : null}
      </div>
    </div>
  );
}

function TermsLine({ terms, onRetry }: { terms: TermsState; onRetry: () => void }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <div>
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
        <p data-proof-mask="">
          {t('privacy.terms', {
            version: terms.acceptance.versionNumber,
            date: formatLongDate(terms.acceptance.acceptedAt, i18n.language),
          })}
        </p>
      )}
    </div>
  );
}
