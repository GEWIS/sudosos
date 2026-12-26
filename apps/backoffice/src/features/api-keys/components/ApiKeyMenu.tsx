import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@sudosos/ui';
import { Ellipsis } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export type ApiKeyAction = 'open' | 'roll' | 'revoke';

export function apiKeyMenuId(apiKeyId: number): string {
  return `api-key-menu-${apiKeyId}`;
}

export interface ApiKeyMenuProps {
  apiKeyId: number;
  name: string;
  editable: boolean;
  canUpdate: boolean;
  canRevoke: boolean;
  holdsScopes: boolean;
  onAction: (action: ApiKeyAction) => void;
}

export function ApiKeyMenu({
  apiKeyId,
  name,
  editable,
  canUpdate,
  canRevoke,
  holdsScopes,
  onAction,
}: ApiKeyMenuProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={t('actions.more', { name })}
          className="size-9 p-0"
          id={apiKeyMenuId(apiKeyId)}
          type="button"
          variant="ghost"
        >
          <Ellipsis aria-hidden="true" className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-w-72">
        <DropdownMenuItem onSelect={() => onAction('open')}>
          {t(editable ? 'actions.edit' : 'actions.view')}
        </DropdownMenuItem>
        {canUpdate ? (
          <DropdownMenuItem disabled={!holdsScopes} onSelect={() => onAction('roll')}>
            <span className="flex flex-col py-1.5">
              {t('actions.roll')}
              {holdsScopes ? null : <span className="text-xs">{t('roll.needsScopes')}</span>}
            </span>
          </DropdownMenuItem>
        ) : null}
        {canRevoke ? (
          <DropdownMenuItem className="text-destructive" onSelect={() => onAction('revoke')}>
            {t('actions.revoke')}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
