import type { UserResponse } from '@sudosos/api';
import { Combobox } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { recipientName, recipientNumber } from '../../hooks/recipient.pure';
import { useRecipientSearch } from '../../hooks/useRecipientSearch';

export interface RecipientPickerProps {
  recipient: UserResponse | null;
  onChange: (recipient: UserResponse | null) => void;
  disabled?: boolean;
}

export function RecipientPicker({ recipient, onChange, disabled }: RecipientPickerProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'invoices.recipient' });
  const { t: tRoot } = useTranslation();
  const [typed, setTyped] = useState<string | null>(null);
  const { matches, truncated, status, retry } = useRecipientSearch(recipient ? '' : (typed ?? '').trim());

  function describe(user: UserResponse): string {
    return [
      recipientNumber(user),
      tRoot(`invoices.recipient.types.${user.type}`, { defaultValue: '' }),
      user.active ? '' : t('inactive'),
    ]
      .filter(Boolean)
      .join(' · ');
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Combobox
        disabled={disabled}
        emptyText={t('noMatch')}
        errorText={t('searchError')}
        inputValue={typed ?? (recipient ? recipientName(recipient) : '')}
        label={t('label')}
        loadingText={t('searching')}
        onInputChange={setTyped}
        onRetry={retry}
        onValueChange={(value) => {
          onChange(matches.find((user) => String(user.id) === value) ?? null);
        }}
        options={matches.map((user) => ({
          value: String(user.id),
          label: recipientName(user),
          description: describe(user),
        }))}
        placeholder={t('search')}
        retryLabel={tRoot('invoices.actions.retry')}
        status={status}
        value={recipient ? String(recipient.id) : null}
      />
      <p className="min-h-4 text-xs text-muted-foreground">
        {recipient ? (
          <>
            <span data-proof-mask={typeof recipient.memberId === 'number' ? undefined : 'compact'}>
              {recipientNumber(recipient)}
            </span>
            {[
              tRoot(`invoices.recipient.types.${recipient.type}`, { defaultValue: '' }),
              recipient.active ? '' : t('inactive'),
            ]
              .filter(Boolean)
              .map((part) => ` · ${part}`)
              .join('')}
          </>
        ) : null}
        <span role="status">{!recipient && truncated ? t('more') : null}</span>
      </p>
    </div>
  );
}
