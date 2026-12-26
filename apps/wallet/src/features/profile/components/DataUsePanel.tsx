import { Alert, Button, cn } from '@sudosos/ui';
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
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'profile' });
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
        {dataExport ? (
          <DataExport dataExport={dataExport} />
        ) : (
          <p className="-mb-2 font-medium">{t('privacy.yourData')}</p>
        )}
        <p className="leading-6">
          <Trans
            t={t}
            i18nKey={dataExport ? 'privacy.closeAccount' : 'privacy.data'}
            values={{ email: privacy }}
            components={{ mail: <MailLink email={privacy} /> }}
          />
          {payoutLink}
        </p>
      </div>
      <div className="text-sm leading-5 text-muted-foreground">
        {terms?.state === 'failed' ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-destructive">{t('privacy.termsFailed')}</p>
            <Button className="h-11" variant="outline" onClick={onRetryTerms}>
              {t('retry')}
            </Button>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-x-5">
          {terms ? (
            <Link className={`${textLinkClass} inline-flex min-h-11 items-center`} to="/terms">
              {terms.state === 'ready' ? (
                <span data-proof-mask="">
                  {t('privacy.terms', {
                    version: terms.acceptance.versionNumber,
                    date: formatLongDate(terms.acceptance.acceptedAt, i18n.language),
                  })}
                </span>
              ) : (
                t('privacy.readTerms')
              )}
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

function DataExport({ dataExport }: { dataExport: DataExportProps }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const introduction = (
    <div className="grid gap-1">
      <p className="font-medium">{t('privacy.yourData')}</p>
      <p className="leading-6">{t('privacy.exportDescription')}</p>
    </div>
  );
  const rowClass = 'flex w-full flex-col items-start gap-3 md:flex-row md:items-center md:justify-between md:gap-4';
  if (dataExport.state === 'loading') {
    return (
      <div className={rowClass}>
        {introduction}
        <Button className="h-11 shrink-0" disabled variant="outline">
          {t('privacy.downloadData')}
        </Button>
      </div>
    );
  }
  return (
    <div className="w-full">
      <div className={rowClass}>
        {introduction}
        <Button
          aria-busy={dataExport.pending || undefined}
          aria-disabled={dataExport.pending || undefined}
          className="h-11 shrink-0 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          onClick={dataExport.pending ? undefined : dataExport.onDownload}
          variant="outline"
        >
          {dataExport.pending ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : null}
          {t('privacy.downloadData')}
        </Button>
      </div>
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
