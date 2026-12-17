import type { EmailPreferences } from '@sudosos/api';
import { savedSwitch, type SwitchSave } from './saved-switch.pure';

export type EmailType = keyof EmailPreferences;

export const EMAIL_TYPES: readonly EmailType[] = ['own', 'chargedByOther'];

export interface EmailSwitch {
  type: EmailType;
  checked: boolean;
  pending: boolean;
  failed: boolean;
}

export type EmailsState = 'loading' | 'failed' | 'ready';

export type EmailSave = SwitchSave;

export type EmailSaves = Partial<Record<EmailType, EmailSave>>;

export function emailSwitches(
  preferences: EmailPreferences | undefined,
  saves: EmailSaves,
  listReadAt: number,
): EmailSwitch[] {
  return EMAIL_TYPES.flatMap((type) => {
    const preference = preferences?.[type];
    if (!preference) return [];
    return [{ type, ...savedSwitch(!!preference.enabled, saves[type], listReadAt) }];
  });
}
