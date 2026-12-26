import { CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export type ApiKeyChangeStatus = { kind: 'saved' } | { kind: 'revoked'; name: string };

export function ChangeStatus({ status }: { status: ApiKeyChangeStatus | null }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  return (
    <div
      className={
        status
          ? 'flex shrink-0 gap-3 rounded-xl border border-success/30 bg-success-bg p-4 text-sm text-foreground'
          : 'sr-only'
      }
      role="status"
    >
      {status ? (
        <>
          <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
          <p>
            {status.kind === 'saved'
              ? t('changes.saved')
              : t('changes.revoked', { name: status.name })}
          </p>
        </>
      ) : null}
    </div>
  );
}
