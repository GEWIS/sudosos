import { isStrongPassword } from '@sudosos/auth';
import { z } from 'zod';

export const passwordFormSchema = z
  .object({
    password: z.string().refine(isStrongPassword, 'signIn.passwordRule'),
    repeat: z.string(),
  })
  .refine(({ password, repeat }) => !isStrongPassword(password) || password === repeat, {
    message: 'signIn.passwordMismatch',
    path: ['repeat'],
  });

export type PasswordFormInput = z.infer<typeof passwordFormSchema>;
