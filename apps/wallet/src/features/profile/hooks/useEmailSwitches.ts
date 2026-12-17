import { useEmailPreferences, useSetEmailPreference } from '@sudosos/api';
import { useState } from 'react';
import { emailSwitches, type EmailSave, type EmailSaves, type EmailsState, type EmailType } from './email-switches.pure';
import { acknowledgeFailures, receiptsChanges, receiptsSetting, type ReceiptsAnswer } from './receipts.pure';

export function useEmailSwitches(id: number, enabled: boolean) {
  const preferences = useEmailPreferences(id, { enabled });
  const setPreference = useSetEmailPreference(id);
  const [saves, setSaves] = useState<EmailSaves>({});
  const state: EmailsState = preferences.data
    ? 'ready'
    : preferences.isError && !preferences.isFetching
      ? 'failed'
      : 'loading';
  const switches = emailSwitches(preferences.data, saves, preferences.dataUpdatedAt);
  const receipts = receiptsSetting(switches);

  const record = (type: EmailType, save: EmailSave) => setSaves((current) => ({ ...current, [type]: save }));

  const onChange = async (type: EmailType, checked: boolean) => {
    const preference = preferences.data?.[type];
    const current = switches.find((item) => item.type === type);
    if (!preference || !current || current.pending) return;
    const previous = current.checked;
    record(type, { enabled: checked, previous, status: 'pending', at: Date.now() });
    try {
      await setPreference.mutateAsync({ path: { id: preference.id }, body: { enabled: checked } });
      record(type, { enabled: checked, previous, status: 'saved', at: Date.now() });
    } catch {
      record(type, { enabled: checked, previous, status: 'failed', at: Date.now() });
    }
  };

  return {
    state,
    receipts,
    onRetry: () => void preferences.refetch(),
    onChoose: async (answer: ReceiptsAnswer) => {
      if (receipts.pending) return;
      const changes = receiptsChanges(switches, answer);
      setSaves((current) => acknowledgeFailures(current, switches, changes, Date.now()));
      await Promise.all(changes.map((change) => onChange(change.type, change.enabled)));
    },
  };
}
