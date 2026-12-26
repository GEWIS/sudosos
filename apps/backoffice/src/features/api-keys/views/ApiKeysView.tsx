import {
  apiKeyErrorKind,
  canOpenApiKeys,
  canOpenUsers,
  useApiKeys,
  useApiKeyScopes,
  useCreateApiKey,
  useRevokeApiKey,
  useRollApiKey,
  useSession,
  useUpdateApiKey,
  type ApiKeyChanges,
  type ApiKeyResponse,
} from '@sudosos/api';
import { Alert, Button, PageHeader, useToday } from '@sudosos/ui';
import { Plus } from 'lucide-react';
import { useRef, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeNotFoundContent } from '../../../layouts/BackofficeNotFound';
import type { TableCardState } from '../../../lib/TableCard';
import { ApiKeyDialog } from '../components/ApiKeyDialog';
import { apiKeyMenuId, type ApiKeyAction } from '../components/ApiKeyMenu';
import { ApiKeysTable, type ApiKeysTableProps } from '../components/ApiKeysTable';
import { ChangeStatus, type ApiKeyChangeStatus } from '../components/ChangeStatus';
import { CreateApiKeyDialog } from '../components/CreateApiKeyDialog';
import { RevokeApiKeyDialog } from '../components/RevokeApiKeyDialog';
import { RollApiKeyDialog } from '../components/RollApiKeyDialog';
import { dutchDay } from '../hooks/expiry.pure';
import type { ApiKeyFields } from '../hooks/key-form.pure';
import { holdsEveryScope } from '../hooks/scopes.pure';

const NEW_KEY_BUTTON_ID = 'new-api-key';

export interface ApiKeysContentProps extends ApiKeysTableProps {
  titleRef?: Ref<HTMLHeadingElement>;
  status: ApiKeyChangeStatus | null;
}

export function ApiKeysContent({ titleRef, status, ...table }: ApiKeysContentProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const expiredCount = table.apiKeys.filter(({ expired }) => expired).length;

  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1" data-viewport-fit="">
      <PageHeader
        actions={
          table.canCreate ? (
            <Button id={NEW_KEY_BUTTON_ID} onClick={table.onCreate} type="button">
              <Plus aria-hidden="true" className="size-4" />
              {t('actions.new')}
            </Button>
          ) : undefined
        }
        className="shrink-0"
        title={t('title')}
        titleRef={titleRef}
      />
      <ChangeStatus status={status} />
      {expiredCount > 0 ? (
        <Alert className="shrink-0" variant="destructive">
          {t('list.expired', { count: expiredCount })}
        </Alert>
      ) : null}
      <ApiKeysTable {...table} />
    </div>
  );
}

type OpenDialog = { kind: 'create' } | { kind: ApiKeyAction; apiKey: ApiKeyResponse };

export function ApiKeysView() {
  const { can } = useSession();
  const allowed = canOpenApiKeys(can);
  const canCreate = can('create', 'all', 'ApiKey', '*');
  const canUpdate = can('update', 'all', 'ApiKey', '*');
  const canRevoke = can('delete', 'all', 'ApiKey', '*');
  const keysQuery = useApiKeys({ enabled: allowed });
  const scopesQuery = useApiKeyScopes({ enabled: allowed && (canCreate || canUpdate) });
  const create = useCreateApiKey();
  const update = useUpdateApiKey();
  const roll = useRollApiKey();
  const revoke = useRevokeApiKey();
  const today = dutchDay(Math.max(useToday(), keysQuery.dataUpdatedAt));
  const title = useRef<HTMLHeadingElement>(null);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [formVersion, setFormVersion] = useState(0);
  const [status, setStatus] = useState<ApiKeyChangeStatus | null>(null);

  if (!allowed) return <BackofficeNotFoundContent />;

  const apiKeys = keysQuery.data ?? [];

  function stateOf(query: { data: unknown; isError: boolean }): TableCardState {
    if (query.data) return 'loaded';
    return query.isError ? 'error' : 'loading';
  }

  function open(next: OpenDialog) {
    setStatus(null);
    setDialog(next);
  }

  function close(change: ApiKeyChangeStatus | null = null) {
    create.reset();
    update.reset();
    roll.reset();
    revoke.reset();
    setStatus(change);
    setDialog(null);
  }

  function returnFocus(event: Event, opened: OpenDialog) {
    event.preventDefault();
    const opener = document.getElementById(
      opened.kind === 'create' ? NEW_KEY_BUTTON_ID : apiKeyMenuId(opened.apiKey.id),
    );
    (opener ?? title.current)?.focus();
  }

  function save(apiKey: ApiKeyResponse, changes: ApiKeyChanges) {
    update.mutate(
      { apiKey, changes },
      {
        onSuccess: () => close({ kind: 'saved' }),
        onError: (error) => {
          if (apiKeyErrorKind(error) === 'changed') setFormVersion((version) => version + 1);
        },
      },
    );
  }

  async function reload() {
    const { isSuccess } = await keysQuery.refetch();
    if (isSuccess && update.error && apiKeyErrorKind(update.error) === 'changed') {
      setFormVersion((version) => version + 1);
    }
  }

  function renderDialog(shown: OpenDialog) {
    const onCloseAutoFocus = (event: Event) => returnFocus(event, shown);
    const form = {
      apiKeys,
      scopeOptions: scopesQuery.data ?? [],
      scopeState: stateOf(scopesQuery),
      today,
      can,
      onRetryScopes: () => void scopesQuery.refetch(),
      onCancel: () => close(),
    };

    if (shown.kind === 'create') {
      return (
        <CreateApiKeyDialog
          {...form}
          onCloseAutoFocus={onCloseAutoFocus}
          error={create.error ? apiKeyErrorKind(create.error) : null}
          onSubmit={(fields: ApiKeyFields) => create.mutate(fields)}
          pending={create.isPending}
          secret={create.data?.secret}
        />
      );
    }

    const opened = shown.apiKey;
    const apiKey = apiKeys.find(({ id }) => id === opened.id) ?? opened;
    if (shown.kind === 'roll') {
      return (
        <RollApiKeyDialog
          apiKey={apiKey}
          error={roll.error ? apiKeyErrorKind(roll.error) : null}
          notReloaded={roll.isError && keysQuery.isError}
          onClose={() => close()}
          onCloseAutoFocus={onCloseAutoFocus}
          onReload={() => void reload()}
          onSubmit={(expiresOn) =>
            roll.mutate({
              id: apiKey.id,
              revision: roll.isError ? apiKey.revision : opened.revision,
              expiresOn,
            })
          }
          pending={roll.isPending}
          secret={roll.data?.secret}
          today={today}
        />
      );
    }
    if (shown.kind === 'revoke') {
      return (
        <RevokeApiKeyDialog
          apiKey={apiKey}
          error={revoke.error ? apiKeyErrorKind(revoke.error) : null}
          onClose={() => close()}
          onCloseAutoFocus={onCloseAutoFocus}
          onConfirm={() =>
            revoke.mutate(
              { id: apiKey.id },
              { onSuccess: () => close({ kind: 'revoked', name: apiKey.name }) },
            )
          }
          pending={revoke.isPending}
          today={today}
        />
      );
    }
    return (
      <ApiKeyDialog
        {...form}
        apiKey={apiKey}
        canUpdate={canUpdate}
        error={update.error ? apiKeyErrorKind(update.error) : null}
        formVersion={formVersion}
        notReloaded={update.isError && keysQuery.isError}
        onCloseAutoFocus={onCloseAutoFocus}
        onReload={() => void reload()}
        onSave={save}
        pending={update.isPending}
      />
    );
  }

  return (
    <>
      <ApiKeysContent
        apiKeys={apiKeys}
        canCreate={canCreate}
        canOpenUsers={canOpenUsers(can)}
        canRevoke={canRevoke}
        canUpdate={canUpdate}
        holdsScopes={({ scopes }) => holdsEveryScope(scopes, can)}
        onAction={(kind, apiKey) => open({ kind, apiKey })}
        onCreate={() => open({ kind: 'create' })}
        onRetry={() => void keysQuery.refetch()}
        state={stateOf(keysQuery)}
        status={status}
        titleRef={title}
        today={today}
      />
      {dialog ? renderDialog(dialog) : null}
    </>
  );
}
