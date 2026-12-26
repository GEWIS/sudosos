export type DetailActionTone = 'safe' | 'primary' | 'other' | 'destructive';

const TONE_ORDER: Readonly<Record<DetailActionTone, number>> = {
  safe: 0,
  primary: 1,
  other: 2,
  destructive: 3,
};

export function orderDetailActions<TAction extends { tone: DetailActionTone }>(
  actions: readonly TAction[],
): TAction[] {
  return [...actions].sort((left, right) => TONE_ORDER[left.tone] - TONE_ORDER[right.tone]);
}
