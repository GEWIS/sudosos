import type { ApiKeyChanges, ApiKeyResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiKeyChanges, saveErrorKey, type ApiKeyFields } from '../hooks/key-form.pure';
import { ApiKeyFacts } from './ApiKeyFacts';
import { ApiKeyForm, type ApiKeyFormContext } from './ApiKeyForm';
import { ScopeList } from './ScopeList';

export interface ApiKeyDialogProps extends ApiKeyFormContext {
  apiKey: ApiKeyResponse;
  canUpdate: boolean;
  formVersion: number;
  notReloaded: boolean;
  onReload: () => void;
  onSave: (apiKey: ApiKeyResponse, changes: ApiKeyChanges) => void;
  onCloseAutoFocus?: (event: Event) => void;
}

function EditForm({
  apiKey,
  onSave,
  ...form
}: Omit<ApiKeyDialogProps, 'canUpdate' | 'formVersion' | 'onCloseAutoFocus'>) {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const [opened] = useState(apiKey);
  const changesOf = (fields: ApiKeyFields) => apiKeyChanges(opened, fields);

  return (
    <ApiKeyForm
      {...form}
      apiKey={opened}
      isUnchanged={(fields) => Object.keys(changesOf(fields)).length === 0}
      onSubmit={(fields) => onSave(opened, changesOf(fields))}
      submitLabel={t('edit.submit')}
    />
  );
}

export function ApiKeyDialog({
  apiKey,
  canUpdate,
  formVersion,
  onCloseAutoFocus,
  ...form
}: ApiKeyDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const editable = canUpdate && !apiKey.expired;
  const { error } = form;

  function notice() {
    if (error && error !== 'duplicate-name' && !(error === 'expired' && apiKey.expired)) {
      return saveErrorKey(error);
    }
    return apiKey.expired ? 'edit.expiredNotice' : undefined;
  }
  const noticeKey = notice();

  return (
    <Dialog busy={form.pending} onOpenChange={form.onCancel} open>
      <DialogContent
        aria-describedby={undefined}
        className="max-w-2xl"
        closeLabel={t('close')}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">
            {editable ? t('edit.title', { name: apiKey.name }) : apiKey.name}
          </DialogTitle>
        </DialogHeader>
        <ApiKeyFacts apiKey={apiKey} withExpiry={!editable} />
        {editable ? (
          <EditForm {...form} apiKey={apiKey} key={formVersion} />
        ) : (
          <>
            {noticeKey ? <Alert variant="destructive">{t(noticeKey)}</Alert> : null}
            <ScopeList scopes={apiKey.scopes} />
            <DialogFooter>
              <Button onClick={form.onCancel} type="button" variant="outline">
                {t('close')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
