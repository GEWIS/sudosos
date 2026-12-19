import { isStrongPassword } from '@sudosos/auth';
import { z } from 'zod';

export const passwordFormSchema = z
  .object({
    currentPassword: z.string().min(1, 'password.currentPasswordRequired'),
    password: z.string().refine(isStrongPassword, 'password.passwordRule'),
    repeat: z.string(),
  })
  .refine(({ password, repeat }) => !isStrongPassword(password) || password === repeat, {
    message: 'password.passwordMismatch',
    path: ['repeat'],
  });

export type PasswordFormInput = z.infer<typeof passwordFormSchema>;
