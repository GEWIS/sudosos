import { Button, cn } from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface CheckoutButtonProps {
  hasBuyer: boolean;
  disabled: boolean;
  countdown?: 1 | 2 | 3 | null;
  recording?: boolean;
  onPress: () => void;
}

export function CheckoutButton({
  hasBuyer,
  disabled,
  countdown = null,
  recording = false,
  onPress,
}: CheckoutButtonProps) {
  const { t } = useTranslation();
  const label =
    countdown !== null
      ? t('checkout.countdown', { seconds: countdown })
      : recording
        ? t('checkout.cashiers.recording')
        : t(hasBuyer ? 'checkout.checkout' : 'checkout.chargeSomeone');
  return (
    <Button
      aria-busy={recording || undefined}
      className={cn(
        'h-[68px] min-w-0 flex-1 touch-manipulation rounded-xl text-[22px] font-bold tabular-nums transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100',
        countdown !== null &&
          'relative overflow-hidden border-2 border-primary bg-card text-accent-text hover:bg-card',
      )}
      disabled={countdown === null && disabled}
      onClick={onPress}
      variant={countdown === null ? 'primary' : 'outline'}
    >
      {recording ? (
        <LoaderCircle aria-hidden="true" className="size-6 shrink-0 motion-safe:animate-spin" />
      ) : null}
      <span className="min-w-0 truncate">{label}</span>
      {countdown !== null ? (
        <span
          aria-hidden="true"
          className="absolute bottom-0 left-0 h-[5px] bg-primary transition-[width] duration-300"
          style={{ width: `${Math.round((countdown / 3) * 100)}%` }}
        />
      ) : null}
    </Button>
  );
}
