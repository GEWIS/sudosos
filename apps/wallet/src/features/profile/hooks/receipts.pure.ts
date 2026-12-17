import { EMAIL_TYPES, type EmailSaves, type EmailSwitch, type EmailType } from './email-switches.pure';

export type ReceiptsAnswer = 'never' | 'chargedByOther' | 'own' | 'always';

export const RECEIPTS_ANSWERS: readonly ReceiptsAnswer[] = ['never', 'chargedByOther', 'own', 'always'];

const RECEIPTS_CHOICES: Record<ReceiptsAnswer, Record<EmailType, boolean>> = {
  never: { own: false, chargedByOther: false },
  chargedByOther: { own: false, chargedByOther: true },
  own: { own: true, chargedByOther: false },
  always: { own: true, chargedByOther: true },
};

export interface ReceiptsSetting {
  answer: ReceiptsAnswer;
  answers: ReceiptsAnswer[];
  pending: boolean;
  failed: boolean;
}

export interface ReceiptsChange {
  type: EmailType;
  enabled: boolean;
}

export function receiptsAnswer(own: boolean, chargedByOther: boolean): ReceiptsAnswer {
  if (own) return chargedByOther ? 'always' : 'own';
  return chargedByOther ? 'chargedByOther' : 'never';
}

export function receiptsSetting(switches: readonly EmailSwitch[]): ReceiptsSetting {
  const checked = (type: EmailType) => switches.some((item) => item.type === type && item.checked);
  const present = new Set(switches.map((item) => item.type));
  return {
    answer: receiptsAnswer(checked('own'), checked('chargedByOther')),
    answers: RECEIPTS_ANSWERS.filter((answer) =>
      EMAIL_TYPES.every((type) => !RECEIPTS_CHOICES[answer][type] || present.has(type)),
    ),
    pending: switches.some((item) => item.pending),
    failed: switches.some((item) => item.failed),
  };
}

export function receiptsChanges(switches: readonly EmailSwitch[], answer: ReceiptsAnswer): ReceiptsChange[] {
  return switches
    .filter((item) => item.checked !== RECEIPTS_CHOICES[answer][item.type])
    .map((item) => ({ type: item.type, enabled: RECEIPTS_CHOICES[answer][item.type] }));
}

export function acknowledgeFailures(
  saves: EmailSaves,
  switches: readonly EmailSwitch[],
  changing: readonly ReceiptsChange[],
  at: number,
): EmailSaves {
  const next: EmailSaves = { ...saves };
  for (const item of switches) {
    if (!item.failed || changing.some((change) => change.type === item.type)) continue;
    next[item.type] = { enabled: item.checked, previous: item.checked, status: 'saved', at };
  }
  return next;
}
