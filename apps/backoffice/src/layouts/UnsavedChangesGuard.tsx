import { ConfirmDialog } from '@sudosos/ui';
import { useBlocker, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

export interface UnsavedChangesGuardProps {
  dirty: boolean;
  harmlessSearchKey?: string;
}

interface GuardLocation {
  pathname: string;
  search: object;
}

function isSameView(current: GuardLocation, next: GuardLocation, ignoredKey: string): boolean {
  const view = ({ pathname, search }: GuardLocation) =>
    JSON.stringify([
      pathname,
      Object.entries(search)
        .filter(([key]) => key !== ignoredKey)
        .sort(([a], [b]) => a.localeCompare(b)),
    ]);
  return view(current) === view(next);
}

function RouterUnsavedChangesGuard({ dirty, harmlessSearchKey }: UnsavedChangesGuardProps) {
  const { t } = useTranslation();
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      dirty &&
      !(harmlessSearchKey !== undefined && isSameView(current, next, harmlessSearchKey)),
    withResolver: true,
    enableBeforeUnload: dirty,
  });

  const open = blocker.status === 'blocked';

  return (
    <ConfirmDialog
      cancelLabel={t('app.cancel', { defaultValue: 'Cancel' })}
      closeLabel={t('app.close')}
      confirmLabel={t('shell.unsavedChanges.leave', { defaultValue: 'Leave without saving' })}
      description={t('shell.unsavedChanges.description', {
        defaultValue: 'You have unsaved changes on this page. Leaving now will discard them.',
      })}
      onConfirm={() => blocker.proceed?.()}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          blocker.reset?.();
        }
      }}
      open={open}
      title={t('shell.unsavedChanges.title', { defaultValue: 'Leave without saving?' })}
    />
  );
}

export function UnsavedChangesGuard(props: UnsavedChangesGuardProps) {
  const router = useRouter({ warn: false });
  if (!router) return null;
  return <RouterUnsavedChangesGuard {...props} />;
}
