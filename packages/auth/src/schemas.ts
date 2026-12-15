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

/**
 * Mirrors `validator.isStrongPassword` defaults: 8+ characters with a lowercase letter, an
 * uppercase letter, a digit and a symbol. The backend does not check this on reset.
 */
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

/** The version is taken from the loaded Terms of Service, never from user input. */
export const acceptTermsSchema = z.object({
  extensiveDataProcessing: z.boolean(),
});
export type AcceptTermsInput = z.infer<typeof acceptTermsSchema>;
