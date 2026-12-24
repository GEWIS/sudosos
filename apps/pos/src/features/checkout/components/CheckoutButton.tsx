import { Button } from '@sudosos/ui';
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
      className="h-16 w-[262px] touch-manipulation text-2xl tabular-nums"
      disabled={countdown === null && disabled}
      onClick={onPress}
      variant={countdown === null ? 'primary' : 'outline'}
    >
      {recording ? (
        <LoaderCircle aria-hidden="true" className="size-6 shrink-0 motion-safe:animate-spin" />
      ) : null}
      {label}
    </Button>
  );
}
