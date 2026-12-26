import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  ApiError,
  canOpenUsers,
  canPreviewUserSync,
  useSession,
  useUserSyncPreview,
  type UserSyncPreviewSource,
} from '@sudosos/api';
import { Alert } from '@sudosos/ui';
import { UserSyncContent } from '../components/UserSyncContent';
import { parsePreviewSearch } from '../hooks/tasks.pure';
import { userSyncErrorMessage } from '../hooks/user-sync.pure';

export function UserSyncAccessDenied() {
  const { t } = useTranslation();
  return (
    <Alert title={t('operations.userSync.noAccessTitle')} variant="destructive">
      {t('operations.userSync.noAccess')}
    </Alert>
  );
}

export function UserSyncPreview() {
  const { t } = useTranslation(undefined, { keyPrefix: 'operations.userSync' });
  const session = useSession();
  const search = parsePreviewSearch(useSearch({ strict: false }));
  const navigate = useNavigate();
  const go = (patch: Partial<typeof search>) => {
    void navigate({ to: '/operations/user-sync', search: { ...search, ...patch }, resetScroll: false });
  };
  const [source, setSource] = useState<UserSyncPreviewSource>(search.source);
  const preview = useUserSyncPreview(search, (task) => go({ task, source, page: 1 }));
  const run = () => preview.run(source);
  const progress = preview.progress;
  const announcement = preview.pending
    ? progress
      ? t('status.progress', {
          done: progress.failed + progress.passed + progress.skipped,
          total: progress.total,
        })
      : t('status.queued')
    : preview.data
      ? t('status.completed')
      : '';
  let error: string | null = null;
  if (preview.failed) error = t('errors.failed');
  if (preview.error) {
    const status = preview.error instanceof ApiError ? preview.error.status : undefined;
    if (status === 404) error = t('errors.expired');
    else if (status === 409) error = t('errors.busy');
    else if (status === 400) error = t('errors.unavailable');
    else error = userSyncErrorMessage(preview.error, t('errors.run'));
  }

  return (
    <UserSyncContent
      announcement={announcement}
      canOpenUsers={canOpenUsers(session.can)}
      data={preview.data}
      error={error}
      onRetry={preview.resume ?? run}
      onRun={run}
      onSourceChange={setSource}
      pending={preview.pending}
      source={source}
      paging={{
        ...search,
        loading: preview.loadingPage,
        onOutcome: (outcome) => go({ outcome, page: 1 }),
        onPage: (page) => go({ page }),
        onSize: (pageSize) => go({ pageSize, page: 1 }),
      }}
    />
  );
}

export function UserSyncView() {
  const session = useSession();
  return canPreviewUserSync(session.can) ? <UserSyncPreview /> : <UserSyncAccessDenied />;
}
