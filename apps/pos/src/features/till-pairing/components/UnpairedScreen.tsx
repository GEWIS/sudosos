import type { TillPairingState } from '@sudosos/api';
import { Alert, QrCode, Skeleton } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { formatPairingCode, pairingAddress } from '../hooks/pairing-code.pure';
import { TillFrame } from '../../../layouts/TillFrame';

export interface UnpairedScreenProps {
  pairing: Exclude<TillPairingState, { state: 'failed' }>;
  lostPairing: boolean;
}

function Step({ number, children }: { number: number; children: ReactNode }) {
  return (
    <li className="flex items-baseline gap-4 text-2xl">
      <span aria-hidden="true" className="font-bold tabular-nums text-accent-text">
        {number}
      </span>
      <span>{children}</span>
    </li>
  );
}

function NewTabLink({ href, children }: { href: string; children?: ReactNode }) {
  return (
    <a
      className="rounded-sm py-2 font-medium text-accent-text underline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      href={href}
      rel="noopener noreferrer"
      target="_blank"
    >
      {children}
    </a>
  );
}

export function UnpairedScreen({ pairing, lostPairing }: UnpairedScreenProps) {
  const { t } = useTranslation();
  const ready = pairing.state === 'ready';
  return (
    <TillFrame>
      <div className="flex flex-col gap-10">
        <div className="flex min-h-14 flex-col items-center justify-end">
          {lostPairing ? <Alert variant="warning">{t('till-pairing.unpaired.lost')}</Alert> : null}
        </div>
        <h1 className="text-center text-5xl font-bold tracking-tight">
          {t('till-pairing.unpaired.title')}
        </h1>
        <div className="flex items-center gap-14">
          <div className="size-80 shrink-0" data-testid="pairing-qr">
            {ready ? (
              <QrCode
                className="size-80 border border-border"
                label={t('till-pairing.unpaired.qrLabel')}
                value={pairing.pairUrl}
              />
            ) : (
              <Skeleton className="size-80" />
            )}
          </div>
          <div className="flex w-md flex-col gap-6">
            <ol className="flex flex-col gap-5">
              <Step number={1}>{t('till-pairing.unpaired.stepScan')}</Step>
              <Step number={2}>{t('till-pairing.unpaired.stepChoose')}</Step>
              <Step number={3}>{t('till-pairing.unpaired.stepCode')}</Step>
            </ol>
            <div aria-live="polite" className="h-18">
              {ready ? (
                <button
                  className="block cursor-pointer rounded-sm font-mono text-7xl leading-none font-bold tracking-wider whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  data-testid="pairing-code"
                  onClick={() =>
                    void navigator.clipboard.writeText(formatPairingCode(pairing.code))
                  }
                  title={t('till-pairing.unpaired.copyCode')}
                  type="button"
                >
                  {formatPairingCode(pairing.code)}
                </button>
              ) : (
                <>
                  <span className="sr-only">{t('till-pairing.unpaired.codeLoading')}</span>
                  <Skeleton className="h-18 w-90" />
                </>
              )}
            </div>
          </div>
        </div>
        <p className="min-h-7 text-center text-lg text-muted-foreground" data-proof-mask="">
          {ready ? (
            <Trans
              t={t}
              i18nKey="till-pairing.unpaired.address"
              values={{ address: pairingAddress(pairing.pairUrl) }}
              components={{ pair: <NewTabLink href={pairing.pairUrl} /> }}
            />
          ) : null}
        </p>
      </div>
    </TillFrame>
  );
}
