import { ApiError, useChangePassword } from '@sudosos/api';
import { useState } from 'react';

function isWrongCurrentPassword(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 403) return false;
  return (
    typeof error.details === 'object' &&
    error.details !== null &&
    'code' in error.details &&
    error.details.code === 'INVALID_CURRENT_PASSWORD'
  );
}

export interface PasswordControl {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  failed: boolean;
  wrongCurrentPassword?: boolean;
  onSubmit: (currentPassword: string, password: string) => void;
}

export interface PasswordChange {
  changed: boolean;
  password: PasswordControl;
  clearChanged: () => void;
}

export function usePasswordChange(id: number): PasswordChange {
  const changePassword = useChangePassword(id);
  const [open, setOpen] = useState(false);
  const [changed, setChanged] = useState(false);

  return {
    changed,
    clearChanged: () => setChanged(false),
    password: {
      open,
      pending: changePassword.isPending,
      failed: changePassword.isError,
      wrongCurrentPassword: isWrongCurrentPassword(changePassword.error),
      onOpenChange: (next) => {
        if (next) {
          changePassword.reset();
          setChanged(false);
        }
        setOpen(next);
      },
      onSubmit: (currentPassword, password) => {
        if (changePassword.isPending) return;
        changePassword.mutate(
          { path: { id }, body: { currentPassword, password } },
          {
            onSuccess: () => {
              setOpen(false);
              setChanged(true);
            },
          },
        );
      },
    },
  };
}
