import { Alert, CopyableField } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { shareLink } from '../hooks/payment-requests.pure';

export function ShareLink({ uuid }: { uuid: string }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payment-requests' });
  const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle');

  return (
    <div className="grid min-w-0 gap-2">
      <CopyableField
        copied={result === 'copied'}
        label={t('share.label')}
        labels={{
          copy: t('actions.copy'),
          copied: t('actions.copied'),
          copyField: t('actions.copyLink'),
        }}
        mono
        onCopy={() => setResult('copied')}
        onCopyError={() => setResult('failed')}
        proofMask
        value={shareLink(window.location.origin, uuid)}
      />
      {result === 'failed' ? (
        <Alert role="alert" variant="warning">
          {t('share.copyFailed')}
        </Alert>
      ) : null}
    </div>
  );
}
