import { useChangeEmail } from '@sudosos/api';
import { useState } from 'react';
import { emailProblem, type EmailProblem } from './email-form.pure';

export interface EmailControl {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  problem: EmailProblem | null;
  onSubmit: (currentPassword: string, email: string) => void;
}

export interface EmailChange {
  changedTo: string | null;
  email: EmailControl;
  clearChanged: () => void;
}

export function useEmailChange(id: number): EmailChange {
  const changeEmail = useChangeEmail(id);
  const [open, setOpen] = useState(false);
  const [changedTo, setChangedTo] = useState<string | null>(null);

  return {
    changedTo,
    clearChanged: () => setChangedTo(null),
    email: {
      open,
      pending: changeEmail.isPending,
      problem: emailProblem(changeEmail.error),
      onOpenChange: (next) => {
        if (next) {
          changeEmail.reset();
          setChangedTo(null);
        }
        setOpen(next);
      },
      onSubmit: (currentPassword, email) => {
        if (changeEmail.isPending) return;
        changeEmail.mutate(
          { path: { id }, body: { currentPassword, email } },
          {
            onSuccess: () => {
              setOpen(false);
              setChangedTo(email);
            },
          },
        );
      },
    },
  };
}
