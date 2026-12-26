import { ApiError } from '@sudosos/api';
import { z } from 'zod';

export const emailFormSchema = z.object({
  currentPassword: z.string().min(1, 'password.currentPasswordRequired'),
  email: z.email('email.invalid').max(64, 'email.tooLong'),
});

export type EmailFormInput = z.infer<typeof emailFormSchema>;

export type EmailProblem =
  | 'password.currentPasswordRequired'
  | 'password.currentPasswordWrong'
  | 'email.taken'
  | 'email.invalid'
  | 'saveFailed';

export function emailProblem(error: unknown): EmailProblem | null {
  if (!error) return null;
  if (error instanceof ApiError && typeof error.details === 'object' && error.details !== null && 'code' in error.details) {
    if (error.status === 403 && error.details.code === 'INVALID_CURRENT_PASSWORD') return 'password.currentPasswordWrong';
    if (error.status === 403 && error.details.code === 'CURRENT_PASSWORD_REQUIRED') return 'password.currentPasswordRequired';
    if (error.status === 409 && error.details.code === 'EMAIL_ALREADY_IN_USE') return 'email.taken';
    if (error.status === 400 && error.details.code === 'INVALID_FIELD') return 'email.invalid';
  }
  return 'saveFailed';
}
