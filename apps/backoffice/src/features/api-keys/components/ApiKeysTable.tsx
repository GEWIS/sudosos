import type { ApiKeyResponse } from '@sudosos/api';
import { Button, cn, type CellContext, type HeaderContext } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { formatDateTime, userFullName } from '../../../lib/format.pure';
import { AMSTERDAM_TIME_ZONE } from '../../../lib/period.pure';
import { ROW_LINK_CLASS, TableCard, type TableCardState } from '../../../lib/TableCard';
import { apiKeyStatus, dutchDay, formatDay } from '../hooks/expiry.pure';
import { summarizeScopes } from '../hooks/scopes.pure';
import { useScopeText } from '../hooks/useScopeText';
import { ApiKeyMenu, type ApiKeyAction } from './ApiKeyMenu';
import { ApiKeyStatusBadge } from './ApiKeyStatusBadge';

export interface ApiKeysTableProps {
  state: TableCardState;
  apiKeys: readonly ApiKeyResponse[];
  today: string;
  canCreate: boolean;
  canUpdate: boolean;
  canRevoke: boolean;
  canOpenUsers: boolean;
  holdsScopes: (apiKey: ApiKeyResponse) => boolean;
  onCreate: () => void;
  onAction: (action: ApiKeyAction, apiKey: ApiKeyResponse) => void;
  onRetry: () => void;
}

const COLUMN_CLASS_NAMES = {
  prefix: '@max-3xl:hidden',
  scopes: '@max-xl:hidden',
  created: '@max-4xl:hidden',
  lastUsed: '@max-3xl:hidden',
  expires: '@max-2xl:hidden',
  actions: 'w-px',
};

const SKELETON_CLASS_NAMES = {
  name: 'w-28',
  prefix: 'w-32',
  scopes: 'w-32',
  created: 'w-24',
  lastUsed: 'w-32',
  expires: 'w-20',
  status: 'w-16 rounded-full',
  actions: 'size-9',
};

interface KeyColumn {
  id: string;
  header: ReactNode;
  cell: (apiKey: ApiKeyResponse) => ReactNode;
}

function KeyHeader({ column }: HeaderContext<ApiKeyResponse, unknown>) {
  return (column.columnDef.meta as KeyColumn).header;
}

function KeyCell({ column, row }: CellContext<ApiKeyResponse, unknown>) {
  return (column.columnDef.meta as KeyColumn).cell(row.original);
}

function Cell({ muted, children }: { muted: boolean; children: ReactNode }) {
  return (
    <div className={cn('flex flex-col items-start leading-4.5', muted && 'text-muted-foreground')}>
      {children}
    </div>
  );
}

export function ApiKeysTable({
  state,
  apiKeys,
  today,
  canCreate,
  canUpdate,
  canRevoke,
  canOpenUsers,
  holdsScopes,
  onCreate,
  onAction,
  onRetry,
}: ApiKeysTableProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const scopeText = useScopeText();
  const locale = i18n.language;

  const columns: KeyColumn[] = [
    {
      id: 'name',
      header: t('list.columns.name'),
      cell: (apiKey) => (
        <button
          className={cn(
            ROW_LINK_CLASS,
            'min-w-25 cursor-pointer rounded-sm text-left leading-4.5 wrap-anywhere',
            apiKey.expired && 'text-muted-foreground',
          )}
          onClick={() => onAction('open', apiKey)}
          type="button"
        >
          {apiKey.name}
        </button>
      ),
    },
    {
      id: 'prefix',
      header: t('list.columns.prefix'),
      cell: (apiKey) => (
        <Cell muted={apiKey.expired}>
          <code className="font-mono text-xs whitespace-nowrap" data-proof-mask="">
            {apiKey.prefix}…
          </code>
        </Cell>
      ),
    },
    {
      id: 'scopes',
      header: t('list.columns.scopes'),
      cell: (apiKey) => {
        const { shown, hiddenCount } = summarizeScopes(apiKey.scopes);
        return (
          <Cell muted={apiKey.expired}>
            {shown.map((scope, index) => (
              <span className="whitespace-nowrap" key={`${scope.entity}:${scope.action}`}>
                {scopeText(scope)}
                {hiddenCount > 0 && index === shown.length - 1 ? (
                  <span className="text-muted-foreground">
                    {' '}
                    {t('list.moreScopes', { count: hiddenCount })}
                  </span>
                ) : null}
              </span>
            ))}
          </Cell>
        );
      },
    },
    {
      id: 'created',
      header: t('list.columns.created'),
      cell: (apiKey) => {
        const { createdAt, createdBy, expired } = apiKey;
        const name = userFullName(createdBy);
        return (
          <Cell muted={expired}>
            <time className="whitespace-nowrap" data-proof-mask="" dateTime={createdAt}>
              {formatDay(dutchDay(createdAt), locale)}
            </time>
            {canOpenUsers ? (
              <Link
                className="text-accent-text underline-offset-4 hover:underline"
                params={{ userId: String(createdBy.id) }}
                state={breadcrumbLinkState([{ label: t('title'), to: '/api-keys' }])}
                to="/users/$userId"
              >
                {name}
              </Link>
            ) : (
              <span>{name}</span>
            )}
          </Cell>
        );
      },
    },
    {
      id: 'lastUsed',
      header: t('list.columns.lastUsed'),
      cell: (apiKey) => (
        <Cell muted={apiKey.expired}>
          {apiKey.lastUsedAt ? (
            <time data-proof-mask="" dateTime={apiKey.lastUsedAt}>
              {formatDateTime(apiKey.lastUsedAt, locale, AMSTERDAM_TIME_ZONE)}
            </time>
          ) : (
            t('list.neverUsed')
          )}
        </Cell>
      ),
    },
    {
      id: 'expires',
      header: t('list.columns.expires'),
      cell: (apiKey) => {
        const { expired, expiresOn } = apiKey;
        const date = expiresOn === null ? '' : formatDay(expiresOn, locale);
        return (
          <Cell muted={false}>
            {expiresOn === null ? (
              t('list.never')
            ) : (
              <time
                className={cn(expired && 'font-medium text-destructive')}
                data-proof-mask=""
                dateTime={expiresOn}
              >
                {expired ? t('list.expiredOn', { date }) : date}
              </time>
            )}
          </Cell>
        );
      },
    },
    {
      id: 'status',
      header: t('list.columns.status'),
      cell: (apiKey) => <ApiKeyStatusBadge status={apiKeyStatus(apiKey, today)} />,
    },
    {
      id: 'actions',
      header: <span className="sr-only">{t('list.columns.actions')}</span>,
      cell: (apiKey) => (
        <ApiKeyMenu
          apiKeyId={apiKey.id}
          canRevoke={canRevoke}
          canUpdate={canUpdate}
          editable={canUpdate && !apiKey.expired}
          holdsScopes={holdsScopes(apiKey)}
          name={apiKey.name}
          onAction={(action) => onAction(action, apiKey)}
        />
      ),
    },
  ];

  return (
    <TableCard
      columnClassNames={COLUMN_CLASS_NAMES}
      columns={columns.map((column) => ({
        id: column.id,
        meta: column,
        header: KeyHeader,
        cell: KeyCell,
      }))}
      data-testid="api-keys-table"
      empty={{
        title: t('list.empty'),
        action: canCreate ? (
          <Button onClick={onCreate} type="button">
            <Plus aria-hidden="true" className="size-4" />
            {t('actions.new')}
          </Button>
        ) : undefined,
      }}
      errorMessage={t('loadError')}
      onRetry={onRetry}
      rows={apiKeys}
      skeletonClassNames={SKELETON_CLASS_NAMES}
      state={state}
      tallRows
    />
  );
}
