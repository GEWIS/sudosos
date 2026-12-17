import { useChangePassword } from '@sudosos/api';
import { useState } from 'react';

export interface PasswordControl {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  failed: boolean;
  onSubmit: (password: string) => void;
}

export interface PasswordChange {
  changed: boolean;
  password: PasswordControl;
}

export function usePasswordChange(id: number): PasswordChange {
  const changePassword = useChangePassword(id);
  const [open, setOpen] = useState(false);
  const [changed, setChanged] = useState(false);

  return {
    changed,
    password: {
      open,
      pending: changePassword.isPending,
      failed: changePassword.isError,
      onOpenChange: (next) => {
        if (changePassword.isPending) return;
        if (next) {
          changePassword.reset();
          setChanged(false);
        }
        setOpen(next);
      },
      onSubmit: (password) => {
        if (changePassword.isPending) return;
        changePassword.mutate(
          { path: { id }, body: { password } },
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
