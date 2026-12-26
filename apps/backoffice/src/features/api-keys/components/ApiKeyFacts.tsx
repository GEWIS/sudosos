import type { ApiKeyResponse } from '@sudosos/api';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDateTime, userFullName } from '../../../lib/format.pure';
import { AMSTERDAM_TIME_ZONE } from '../../../lib/period.pure';
import { dutchDay, formatDay } from '../hooks/expiry.pure';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}

export interface ApiKeyFactsProps {
  apiKey: ApiKeyResponse;
  withExpiry: boolean;
}

export function ApiKeyFacts({ apiKey, withExpiry }: ApiKeyFactsProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const locale = i18n.language;
  const { createdAt, createdBy, expired, expiresOn, lastUsedAt, prefix } = apiKey;
  const lastDay = expiresOn === null ? t('list.never') : formatDay(expiresOn, locale);

  return (
    <dl className="grid gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
      <Fact label={t('list.columns.prefix')}>
        <code className="font-mono text-xs" data-proof-mask="">
          {prefix}…
        </code>
      </Fact>
      <Fact label={t('list.columns.created')}>
        <time data-proof-mask="" dateTime={createdAt}>
          {formatDay(dutchDay(createdAt), locale)}
        </time>
        , {userFullName(createdBy)}
      </Fact>
      <Fact label={t('list.columns.lastUsed')}>
        {lastUsedAt ? (
          <time data-proof-mask="" dateTime={lastUsedAt}>
            {formatDateTime(lastUsedAt, locale, AMSTERDAM_TIME_ZONE)}
          </time>
        ) : (
          t('list.neverUsed')
        )}
      </Fact>
      {withExpiry ? (
        <Fact label={t('list.columns.expires')}>
          {expired ? t('list.expiredOn', { date: lastDay }) : lastDay}
        </Fact>
      ) : null}
    </dl>
  );
}
