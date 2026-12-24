import { Button, cn } from '@sudosos/ui';
import { Delete } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { KeypadKey } from '../hooks/keypad.pure';

const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'E', '0', 'back'] as const;

export function Keypad({ busy, onPress }: { busy: boolean; onPress: (key: KeypadKey) => void }) {
  const { t } = useTranslation();
  return (
    <div
      aria-label={t('operator-unlock.pad.keys')}
      className="grid grid-cols-[repeat(3,95px)] grid-rows-[repeat(4,95px)] gap-3"
      role="group"
    >
      {keys.map((key) => {
        const digit = key !== 'E' && key !== 'back';
        return (
          <Button
            aria-disabled={busy}
            aria-label={key === 'back' ? t('operator-unlock.pad.backspace') : undefined}
            className={cn(
              'size-[95px] touch-manipulation p-0 text-5xl font-bold shadow-sm select-none active:scale-100 aria-disabled:opacity-60 aria-disabled:delay-200',
              !digit &&
                'border-3 border-primary text-accent-text hover:bg-primary-soft active:bg-primary-soft',
            )}
            data-key={key}
            key={key}
            onClick={() => onPress(key)}
            onPointerDown={(event) => event.preventDefault()}
            variant={digit ? 'primary' : 'outline'}
          >
            {key === 'back' ? <Delete aria-hidden="true" className="size-12" /> : key}
          </Button>
        );
      })}
    </div>
  );
}
