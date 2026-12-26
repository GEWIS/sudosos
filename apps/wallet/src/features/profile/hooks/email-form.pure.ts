import { ApiError } from '@sudosos/api';
import { z } from 'zod';

export const emailFormSchema = z.object({
  email: z.email('email.invalid').max(64, 'email.tooLong'),
});

export type EmailFormInput = z.infer<typeof emailFormSchema>;

export type EmailProblem = 'email.taken' | 'email.invalid' | 'saveFailed';

export function emailProblem(error: unknown): EmailProblem | null {
  if (!error) return null;
  if (error instanceof ApiError && typeof error.details === 'object' && error.details !== null && 'code' in error.details) {
    if (error.status === 409 && error.details.code === 'EMAIL_ALREADY_IN_USE') return 'email.taken';
    if (error.status === 400 && error.details.code === 'INVALID_FIELD') return 'email.invalid';
  }
  return 'saveFailed';
}
