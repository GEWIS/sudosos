import { Button, cn } from '@sudosos/ui';
import { ChevronDown, ChevronRight, Lock, LockOpen, Nfc, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Buyer } from '../hooks/useCheckout';
import { AgeMark } from './AgeMark';

export interface OrderHeaderProps {
  buyer: Pick<Buyer, 'name' | 'firstName' | 'ofAge' | 'locked'> | null;
  lockedBuyerName?: string | null;
  selfService?: boolean;
  disabled?: boolean;
  isChargingOther?: boolean;
  onPickBuyer?: () => void;
  onLockBuyer?: () => void;
  onLinkCard?: () => void;
}

const headerClass =
  'flex min-h-[64px] shrink-0 items-center justify-between gap-2.5 border-b border-border pb-3.5';

export function OrderHeader({
  buyer,
  lockedBuyerName = null,
  selfService = false,
  disabled = false,
  isChargingOther = false,
  onPickBuyer,
  onLockBuyer,
  onLinkCard,
}: OrderHeaderProps) {
  const { t } = useTranslation();

  if (selfService) {
    if (isChargingOther) {
      return (
        <div className={headerClass}>
          <Button
            className="flex h-[50px] w-full min-w-0 touch-manipulation items-center justify-between gap-2.5 rounded-[10px] border-2 border-primary bg-primary/10 px-4 text-base font-bold text-accent-text transition-transform duration-100 hover:bg-primary/15 active:scale-[0.98] motion-reduce:active:scale-100"
            data-testid="buyer"
            disabled={disabled || !onPickBuyer}
            onClick={onPickBuyer}
            variant="outline"
          >
            <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
              <UserRound aria-hidden="true" className="size-[18px] shrink-0" />
              <span className="min-w-0 truncate">{buyer?.name ?? t('checkout.order.noOne')}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1 text-sm font-semibold">
              <span>{t('checkout.order.change')}</span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
            </span>
          </Button>
        </div>
      );
    }

    const selfName = buyer?.firstName || buyer?.name || t('checkout.order.noOne');
    const selfBuyerClass =
      'flex h-[50px] min-w-0 flex-1 items-center justify-start gap-2 overflow-hidden rounded-[10px] border border-border bg-card px-3.5 text-base font-bold text-foreground';
    const selfBuyerContent = (
      <>
        <UserRound aria-hidden="true" className="size-[18px] shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate">{selfName}</span>
      </>
    );

    return (
      <div className={headerClass}>
        {onLinkCard ? (
          <Button
            aria-label={t('checkout.linkCard')}
            className="h-[50px] shrink-0 touch-manipulation gap-1.5 rounded-[10px] border border-border bg-card px-3 text-[13.5px] font-semibold text-foreground transition-transform duration-100 hover:bg-background active:scale-[0.98] motion-reduce:active:scale-100"
            disabled={disabled}
            onClick={onLinkCard}
            variant="outline"
          >
            <Nfc aria-hidden="true" className="size-4 shrink-0" />
            <span>{t('checkout.linkCard')}</span>
          </Button>
        ) : null}
        {onPickBuyer ? (
          <Button
            className={cn(
              selfBuyerClass,
              'justify-between touch-manipulation transition-transform duration-100 hover:bg-background active:scale-[0.98] motion-reduce:active:scale-100',
            )}
            data-testid="buyer"
            disabled={disabled}
            onClick={onPickBuyer}
            variant="outline"
          >
            <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
              {selfBuyerContent}
            </span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          </Button>
        ) : (
          <div className={selfBuyerClass} data-testid="buyer">
            {selfBuyerContent}
          </div>
        )}
      </div>
    );
  }

  const isLockedHere = buyer?.locked ?? false;
  const isOverridingLocked = !isLockedHere && Boolean(lockedBuyerName);

  if (buyer !== null || isOverridingLocked) {
    const LockIcon = isLockedHere || isOverridingLocked ? Lock : LockOpen;
    const displayName = buyer?.name ?? t('checkout.order.noOne');
    return (
      <div className={headerClass}>
        {onLockBuyer !== undefined ? (
          <Button
            aria-label={
              isOverridingLocked
                ? t('checkout.order.returnToLocked', { buyer: lockedBuyerName })
                : t('checkout.order.lock')
            }
            aria-pressed={isLockedHere}
            className={cn(
              'h-[50px] w-[50px] shrink-0 touch-manipulation rounded-[10px] p-0 transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100',
              isLockedHere
                ? 'border-primary bg-primary/10 text-accent-text hover:bg-primary/15'
                : isOverridingLocked
                  ? 'relative border-dashed border-primary/70 bg-primary/5 text-accent-text hover:bg-primary/10'
                  : 'border-border bg-card text-foreground hover:bg-background',
            )}
            disabled={disabled}
            onClick={onLockBuyer}
            variant="outline"
          >
            <LockIcon aria-hidden="true" className="size-5" />
            {isOverridingLocked ? (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary"
              />
            ) : null}
          </Button>
        ) : (
          <span className="shrink-0 pl-1 text-sm font-semibold text-muted-foreground">
            {t('checkout.order.for')}
          </span>
        )}
        <Button
          className={cn(
            'h-[50px] min-w-0 flex-1 touch-manipulation justify-between gap-2 rounded-[10px] px-3.5 transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100',
            isOverridingLocked
              ? 'border-border bg-card text-foreground hover:bg-background'
              : 'text-[16.5px] font-bold',
            onLockBuyer === undefined && 'max-w-[210px]',
          )}
          data-testid="buyer"
          disabled={disabled || !onPickBuyer}
          onClick={onPickBuyer}
          variant={isOverridingLocked ? 'outline' : 'primary'}
        >
          <span className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
            <UserRound
              aria-hidden="true"
              className={cn('size-[19px] shrink-0', isOverridingLocked && 'text-muted-foreground')}
            />
            {isOverridingLocked ? (
              <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
                <span className="truncate text-[14.5px] font-bold text-foreground">
                  {displayName}
                </span>
                <span className="truncate text-[11px] font-medium text-accent-text">
                  {t('checkout.order.returnsTo', { buyer: lockedBuyerName })}
                </span>
              </span>
            ) : (
              <span className="min-w-0 truncate">{displayName}</span>
            )}
          </span>
          {buyer?.ofAge === false ? (
            <AgeMark />
          ) : (
            <ChevronDown
              aria-hidden="true"
              className={cn(
                'size-4 shrink-0',
                isOverridingLocked ? 'text-muted-foreground' : 'opacity-85',
              )}
            />
          )}
        </Button>
      </div>
    );
  }

  return (
    <div className={headerClass}>
      <span className="pl-1 text-sm font-semibold text-muted-foreground">
        {t('checkout.order.for')}
      </span>
      <Button
        className="h-[50px] max-w-[210px] shrink-0 touch-manipulation gap-2 rounded-[10px] border-border bg-card px-4 text-base font-semibold text-foreground transition-transform duration-100 hover:bg-background active:scale-[0.98] motion-reduce:active:scale-100"
        data-testid="buyer"
        disabled={disabled || !onPickBuyer}
        onClick={onPickBuyer}
        variant="outline"
      >
        <UserRound aria-hidden="true" className="size-[18px] shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate">{t('checkout.order.noOne')}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Button>
    </div>
  );
}
