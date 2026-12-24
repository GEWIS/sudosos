import { Button, cn } from '@sudosos/ui';
import { Lock, LockOpen, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Buyer } from '../hooks/useCheckout';
import { AgeMark } from './AgeMark';

export interface OrderHeaderProps {
  buyer: Pick<Buyer, 'name' | 'ofAge' | 'locked'> | null;
  onPickBuyer?: () => void;
  onLockBuyer?: () => void;
}

export function OrderHeader({ buyer, onPickBuyer, onLockBuyer }: OrderHeaderProps) {
  const { t } = useTranslation();
  const hasLock = buyer !== null && onLockBuyer !== undefined;
  const LockIcon = buyer?.locked ? Lock : LockOpen;
  const buyerBox = 'flex h-[50px] min-w-0 items-center gap-3 rounded-lg px-4 text-xl font-normal';
  const name = (
    <>
      <UserRound aria-hidden="true" className="size-6 shrink-0" />
      <span className="truncate">{buyer?.name ?? t('checkout.order.noOne')}</span>
    </>
  );
  return (
    <div className="flex h-[50px] items-center gap-2">
      {hasLock ? (
        <Button
          aria-label={t('checkout.order.lock')}
          aria-pressed={buyer.locked}
          className="h-[52px] w-[60px] shrink-0 touch-manipulation p-0"
          onClick={onLockBuyer}
          variant={buyer.locked ? 'primary' : 'outline'}
        >
          <LockIcon aria-hidden="true" className="size-7" />
        </Button>
      ) : (
        <span className="min-w-0 flex-1 text-sm leading-tight font-semibold">
          {t('checkout.order.for')}
        </span>
      )}
      <div
        className={cn(
          'ml-auto flex shrink-0 items-center gap-2',
          hasLock ? 'max-w-[278px]' : 'max-w-[262px]',
        )}
      >
        {buyer?.ofAge === false ? <AgeMark /> : null}
        {onPickBuyer ? (
          <Button
            className={cn('touch-manipulation', buyerBox)}
            data-testid="buyer"
            onClick={onPickBuyer}
          >
            {name}
          </Button>
        ) : (
          <div className={cn('bg-muted', buyerBox)} data-testid="buyer">
            {name}
          </div>
        )}
      </div>
    </div>
  );
}
