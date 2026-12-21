import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { useBlocker, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

export interface UnsavedChangesGuardProps {
  dirty: boolean;
}

function RouterUnsavedChangesGuard({ dirty }: UnsavedChangesGuardProps) {
  const { t } = useTranslation();
  const blocker = useBlocker({
    shouldBlockFn: () => dirty,
    withResolver: true,
    enableBeforeUnload: dirty,
  });

  const open = blocker.status === 'blocked';

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          blocker.reset?.();
        }
      }}
      open={open}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t('shell.unsavedChanges.title', { defaultValue: 'Leave without saving?' })}
          </DialogTitle>
          <DialogDescription>
            {t('shell.unsavedChanges.description', {
              defaultValue:
                'You have unsaved changes on this page. Leaving now will discard them.',
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
          <Button
            onClick={() => blocker.reset?.()}
            size="sm"
            type="button"
            variant="outline"
          >
            {t('shell.unsavedChanges.stay', { defaultValue: 'Stay' })}
          </Button>
          <Button
            onClick={() => blocker.proceed?.()}
            size="sm"
            type="button"
            variant="destructive"
          >
            {t('shell.unsavedChanges.leave', { defaultValue: 'Leave without saving' })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function UnsavedChangesGuard({ dirty }: UnsavedChangesGuardProps) {
  const router = useRouter({ warn: false });
  if (!router) return null;
  return <RouterUnsavedChangesGuard dirty={dirty} />;
}
