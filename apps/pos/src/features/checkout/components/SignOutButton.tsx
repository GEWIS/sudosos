import { Button, cn } from '@sudosos/ui';
import { LogOut } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { IDLE_SECONDS, useIdleSeconds } from '../hooks/useIdleSeconds';

const LAST_SECONDS = 10;

export interface SignOutButtonProps {
  idleMsLeft: () => number | null;
  showsTimer: boolean;
  disabled: boolean;
  onPress: () => void;
}

export function SignOutButton({ idleMsLeft, showsTimer, disabled, onPress }: SignOutButtonProps) {
  const { t } = useTranslation();
  const hintId = useId();
  const seconds = useIdleSeconds(idleMsLeft, showsTimer);
  const isEnding = showsTimer && seconds <= LAST_SECONDS;
  return (
    <Button
      aria-describedby={showsTimer ? hintId : undefined}
      aria-label={t('checkout.signOut')}
      className={cn(
        'relative flex h-[68px] w-[72px] shrink-0 touch-manipulation flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border border-border bg-card p-0 text-foreground transition-[transform,background-color] duration-100 hover:bg-background active:scale-[0.98] motion-reduce:active:scale-100',
        isEnding && 'border-warning text-warning hover:text-warning',
      )}
      disabled={disabled}
      onClick={onPress}
      variant="outline"
    >
      <span aria-hidden="true" className="flex items-center gap-1">
        <LogOut className="size-[18px]" />
        <span
          className={cn(
            'min-w-[2ch] text-[15px] leading-none font-bold tabular-nums',
            !showsTimer && 'invisible',
          )}
          data-proof-mask=""
          data-testid="idle-seconds"
        >
          {seconds}
        </span>
      </span>
      <span className="text-[10.5px] leading-none font-bold">{t('checkout.signOut')}</span>
      {showsTimer ? (
        <>
          <span className="sr-only" id={hintId}>
            {t('checkout.signsOutIn', { count: seconds })}
          </span>
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-[5px]"
            data-proof-mask=""
          >
            <span
              className={cn(
                'block h-full transition-[width] duration-300 motion-reduce:transition-none',
                isEnding ? 'bg-warning' : 'bg-muted-foreground/40',
              )}
              style={{ width: `${Math.round((seconds / IDLE_SECONDS) * 100)}%` }}
            />
          </span>
        </>
      ) : null}
    </Button>
  );
}
