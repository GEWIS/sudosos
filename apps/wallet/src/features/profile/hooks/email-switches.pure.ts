import type { EmailPreferences } from '@sudosos/api';

export type EmailType = keyof EmailPreferences;

export const EMAIL_TYPES: readonly EmailType[] = ['own', 'chargedByOther'];

export interface EmailSwitch {
  type: EmailType;
  checked: boolean;
  pending: boolean;
  failed: boolean;
}

export type EmailsState = 'loading' | 'failed' | 'ready';

export interface EmailSave {
  enabled: boolean;
  previous: boolean;
  status: 'pending' | 'saved' | 'failed';
  at: number;
}

export type EmailSaves = Partial<Record<EmailType, EmailSave>>;

export function emailSwitches(
  preferences: EmailPreferences | undefined,
  saves: EmailSaves,
  listReadAt: number,
): EmailSwitch[] {
  return EMAIL_TYPES.flatMap((type) => {
    const preference = preferences?.[type];
    if (!preference) return [];
    const stored = !!preference.enabled;
    const save = saves[type];
    const ahead = !!save && (save.status === 'pending' || listReadAt < save.at);
    const checked = !save || !ahead ? stored : save.status === 'failed' ? save.previous : save.enabled;
    return [{ type, checked, pending: save?.status === 'pending', failed: save?.status === 'failed' }];
  });
}
