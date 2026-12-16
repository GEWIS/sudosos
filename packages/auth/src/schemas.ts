import { z } from 'zod';

export const localLoginSchema = z.object({
  accountMail: z.email('validation.emailInvalid'),
  password: z.string().min(1, 'validation.passwordRequired'),
});
export type LocalLoginInput = z.infer<typeof localLoginSchema>;

export const gewisLdapLoginSchema = z.object({
  accountName: z.string().trim().min(1, 'validation.accountNameRequired'),
  password: z.string().min(1, 'validation.passwordRequired'),
});
export type GewisLdapLoginInput = z.infer<typeof gewisLdapLoginSchema>;

export const passwordResetRequestSchema = z.object({
  accountMail: z.email('validation.emailInvalid'),
});
export type PasswordResetRequestInput = z.infer<typeof passwordResetRequestSchema>;

export function isStrongPassword(password: string): boolean {
  return (
    password.length >= 8 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}

export const passwordResetSchema = z
  .object({
    password: z.string().refine(isStrongPassword, 'validation.passwordWeak'),
    confirmPassword: z.string(),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'validation.passwordMismatch',
    path: ['confirmPassword'],
  });
export type PasswordResetInput = z.infer<typeof passwordResetSchema>;

export const acceptTermsSchema = z.object({
  extensiveDataProcessing: z.boolean(),
});
export type AcceptTermsInput = z.infer<typeof acceptTermsSchema>;
