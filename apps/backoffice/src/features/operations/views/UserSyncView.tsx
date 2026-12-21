import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  canOpenUsers as hasUserListPermission,
  canPreviewUserSync as hasUserSyncPermission,
  useSession,
  useUserSyncPreview,
  type UserSyncPreviewSource,
} from '@sudosos/api';
import { Alert } from '@sudosos/ui';
import { UserSyncContent } from '../components/UserSyncContent';
import { userSyncErrorMessage } from '../hooks/user-sync.pure';

export const USER_SYNC_BACKEND_TASKS_PR_URL = 'https://github.com/GEWIS/sudosos/pull/54';

export function UserSyncAccessDenied() {
  const { t } = useTranslation();
  return (
    <Alert title={t('operations.userSync.noAccessTitle')} variant="destructive">
      {t('operations.userSync.noAccess')}
    </Alert>
  );
}

export function UserSyncPreview({ disabled = false }: { disabled?: boolean }) {
  const { t } = useTranslation();
  const session = useSession();
  const preview = useUserSyncPreview();
  const [source, setSource] = useState<UserSyncPreviewSource>('ALL');
  const [announcement, setAnnouncement] = useState('');

  const runPreview = async (selected: UserSyncPreviewSource) => {
    setAnnouncement('');
    const result = await preview.run(selected);
    if (result) setAnnouncement(t('operations.userSync.status.completed'));
  };

  return (
    <UserSyncContent
      announcement={announcement}
      canOpenUsers={hasUserListPermission(session.can)}
      data={preview.data}
      disabled={disabled}
      error={
        preview.error
          ? userSyncErrorMessage(preview.error, t('operations.userSync.errors.run'))
          : null
      }
      onRetry={() => void runPreview(source)}
      onRun={() => void runPreview(source)}
      onSourceChange={(next) => {
        setSource(next);
        setAnnouncement('');
      }}
      pending={preview.pending}
      source={source}
    />
  );
}

export function UserSyncWipNotice() {
  const { t } = useTranslation();
  return (
    <Alert
      className="shrink-0"
      data-testid="user-sync-wip"
      title={t('operations.userSync.wip.title')}
      variant="warning"
    >
      <div className="flex flex-col items-start gap-1">
        <span>{t('operations.userSync.wip.body')}</span>
        <a
          className="font-medium text-accent-text underline underline-offset-4 transition-colors hover:text-foreground"
          href={USER_SYNC_BACKEND_TASKS_PR_URL}
          rel="noopener noreferrer"
          target="_blank"
        >
          {t('operations.userSync.wip.link')}
        </a>
      </div>
    </Alert>
  );
}

export function UserSyncWipFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1" data-testid="user-sync-wip-page">
      <UserSyncWipNotice />
      <div
        aria-disabled="true"
        className="pointer-events-none flex min-h-0 flex-1 select-none flex-col opacity-60 grayscale"
        data-testid="user-sync-wip-content"
        inert={true}
      >
        {children}
      </div>
    </div>
  );
}

export function UserSyncView() {
  const session = useSession();
  if (!hasUserSyncPermission(session.can)) {
    return <UserSyncAccessDenied />;
  }
  return (
    <UserSyncWipFrame>
      <UserSyncPreview disabled />
    </UserSyncWipFrame>
  );
}
