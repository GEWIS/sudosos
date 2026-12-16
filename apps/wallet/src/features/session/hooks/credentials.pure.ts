import type { ResetLink } from '@sudosos/auth';

export function readResetLink(searchStr: string): ResetLink | null {
  const params = new URLSearchParams(searchStr);
  const accountMail = params.get('email');
  const token = params.get('token');
  if (!accountMail && !token) return null;
  return { accountMail: accountMail ?? '', token: token || null };
}
