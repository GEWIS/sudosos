import { Button } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export interface CheckoutButtonProps {
  hasBuyer: boolean;
  disabled: boolean;
  onPress: () => void;
}

export function CheckoutButton({ hasBuyer, disabled, onPress }: CheckoutButtonProps) {
  const { t } = useTranslation();
  return (
    <Button
      className="h-16 w-[262px] touch-manipulation text-2xl"
      disabled={disabled}
      onClick={onPress}
    >
      {t(hasBuyer ? 'checkout.checkout' : 'checkout.chargeSomeone')}
    </Button>
  );
}
