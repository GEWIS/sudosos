import { Button, cn } from '@sudosos/ui';
import { Delete } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { KeypadKey } from '../hooks/keypad.pure';

const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'E', '0', 'back'] as const;

export function Keypad({
  busy,
  onPress,
  compact = false,
}: {
  busy: boolean;
  onPress: (key: KeypadKey) => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div
      aria-label={t('operator-unlock.pad.keys')}
      className={
        compact
          ? 'grid w-full grid-cols-3 gap-2.5'
          : 'grid grid-cols-[repeat(3,95px)] grid-rows-[repeat(4,95px)] gap-3'
      }
      data-testid="keypad"
      role="group"
    >
      {keys.map((key) => {
        const digit = key !== 'E' && key !== 'back';
        return (
          <Button
            aria-disabled={busy}
            aria-label={key === 'back' ? t('operator-unlock.pad.backspace') : undefined}
            className={cn(
              'touch-manipulation p-0 font-bold shadow-sm select-none aria-disabled:opacity-60 aria-disabled:delay-200',
              compact
                ? 'h-[60px] w-full rounded-xl text-2xl active:scale-[0.98] motion-reduce:active:scale-100'
                : 'size-[95px] text-5xl active:scale-100',
              !digit &&
                cn(
                  'border-primary text-accent-text hover:bg-primary-soft active:bg-primary-soft',
                  compact ? 'border-2' : 'border-3',
                ),
            )}
            data-key={key}
            key={key}
            onClick={() => onPress(key)}
            onPointerDown={(event) => event.preventDefault()}
            variant={digit ? 'primary' : 'outline'}
          >
            {key === 'back' ? (
              <Delete aria-hidden="true" className={compact ? 'size-6' : 'size-12'} />
            ) : (
              key
            )}
          </Button>
        );
      })}
    </div>
  );
}
