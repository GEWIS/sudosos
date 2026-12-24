import { Button, formatMoney, PosWaveBackdrop } from '@sudosos/ui';
import { Nfc, Settings } from 'lucide-react';
import { useRef, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Coverable } from '../../../layouts/covered';
import type { TillWorkspaceProps } from '../../../layouts/workspace';
import { OrderRail } from '../components/OrderRail';
import { ProductGrid } from '../components/ProductGrid';
import { ProductSearch } from '../components/ProductSearch';
import { isSecondTap, type Tap } from '../hooks/second-tap.pure';
import type { Checkout } from '../hooks/useCheckout';

export interface CheckoutViewProps
  extends Pick<TillWorkspaceProps, 'leave' | 'openSettings' | 'openLinkCard'> {
  checkout: Checkout;
  buyerPicker?: ReactNode;
  onPickBuyer?: () => void;
}

export function CheckoutView({
  checkout,
  buyerPicker = null,
  onPickBuyer,
  leave,
  openSettings,
  openLinkCard,
}: CheckoutViewProps) {
  const { t, i18n } = useTranslation();
  const { pointOfSale, tiles, categories, filter, left, tooExpensive, isSaleRunning } = checkout;
  const selfService = pointOfSale.useAuthentication;
  const money = (cents: number) => formatMoney(cents, i18n.language);
  const pickerTapRef = useRef<Tap | null>(null);
  const stopSecondTap = (event: MouseEvent) => {
    const { detail, timeStamp, clientX, clientY } = event;
    const isPressedByKey = detail === 0;
    if (isPressedByKey) return;
    if (buyerPicker !== null) {
      pickerTapRef.current = { timeStamp, clientX, clientY };
      return;
    }
    const pickerTap = pickerTapRef.current;
    pickerTapRef.current = null;
    if (pickerTap && isSecondTap(pickerTap, event)) event.stopPropagation();
  };
  return (
    <div className="relative h-dvh overflow-hidden bg-background">
      <PosWaveBackdrop className="pointer-events-none absolute inset-y-0 right-0 h-full w-2/5" />
      <main>
        <div className="absolute inset-x-8 top-8 bottom-[91px] rounded-2xl bg-card shadow-lg" />
        <div className="contents" onClickCapture={stopSecondTap} role="presentation">
          <Coverable covered={buyerPicker !== null}>
            <ProductSearch categories={categories} filter={filter} onFilter={checkout.setFilter} />
            <ProductGrid
              isSearching={filter.search !== ''}
              left={left}
              onAdd={checkout.add}
              tiles={tiles}
            />
          </Coverable>
          {buyerPicker}
        </div>
        <div
          className="pointer-events-none absolute right-[418px] bottom-[132px] left-[72px] flex justify-center"
          role="status"
        >
          {tooExpensive ? (
            <p className="rounded-xl bg-foreground px-6 py-3 text-xl font-semibold text-background shadow-lg">
              {t('checkout.products.tooExpensive', {
                left: money(tooExpensive.leftCents),
                product: tooExpensive.product,
                price: money(tooExpensive.priceCents),
              })}
            </p>
          ) : null}
        </div>
        <OrderRail
          checkout={checkout}
          onLockBuyer={selfService ? undefined : checkout.lockBuyer}
          onPickBuyer={onPickBuyer}
          onSignOut={selfService ? leave : undefined}
        />
      </main>
      <footer>
        <Button
          aria-label={t('checkout.settings')}
          className="absolute bottom-[23px] left-5 size-12 touch-manipulation p-0"
          disabled={isSaleRunning}
          onClick={openSettings}
          variant="ghost"
        >
          <Settings aria-hidden="true" className="size-8" />
        </Button>
        {selfService ? (
          <Button
            aria-label={t('checkout.linkCard')}
            className="absolute bottom-[23px] left-[108px] size-12 touch-manipulation p-0"
            disabled={isSaleRunning}
            onClick={openLinkCard}
            variant="ghost"
          >
            <Nfc aria-hidden="true" className="size-8" />
          </Button>
        ) : null}
        <h1 className="absolute bottom-[23px] left-[196px] max-w-lg truncate text-base leading-[48px] font-medium text-muted-foreground">
          {pointOfSale.name}
        </h1>
      </footer>
    </div>
  );
}
