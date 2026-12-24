import { Button, PosWaveBackdrop, useFlight } from '@sudosos/ui';
import { Nfc, Settings } from 'lucide-react';
import { useRef, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Coverable } from '../../../layouts/covered';
import type { TillWorkspaceProps } from '../../../layouts/workspace';
import { OrderRail } from '../components/OrderRail';
import { ProductGrid } from '../components/ProductGrid';
import { ProductSearch } from '../components/ProductSearch';
import { TillMessage } from '../components/TillMessage';
import type { Tile } from '../hooks/products.pure';
import { isSecondTap, type Tap } from '../hooks/second-tap.pure';
import type { Checkout } from '../hooks/useCheckout';

export interface CheckoutViewProps
  extends Pick<TillWorkspaceProps, 'leave' | 'openSettings' | 'openLinkCard'> {
  checkout: Checkout;
  screen?: { key: unknown; content: ReactNode } | null;
  onPickBuyer?: () => void;
  onCheckout?: () => void;
}

export function CheckoutView({
  checkout,
  screen = null,
  onPickBuyer,
  onCheckout,
  leave,
  openSettings,
  openLinkCard,
}: CheckoutViewProps) {
  const { t } = useTranslation();
  const { pointOfSale, tiles, categories, filter, left, isSaleRunning, mayChangeOrder } = checkout;
  const selfService = pointOfSale.useAuthentication;
  const { layer, fly } = useFlight();
  const mainRef = useRef<HTMLElement>(null);
  const lastTapRef = useRef<{ tap: Tap; screen: unknown } | null>(null);
  const stopSecondTap = (event: MouseEvent) => {
    const { detail, timeStamp, clientX, clientY } = event;
    const isPressedByKey = detail === 0;
    if (isPressedByKey) return;
    const last = lastTapRef.current;
    const isOnNewScreen = last !== null && last.screen !== screen?.key;
    if (isOnNewScreen && isSecondTap(last.tap, event)) {
      if (screen === null) lastTapRef.current = null;
      event.stopPropagation();
      return;
    }
    lastTapRef.current = { tap: { timeStamp, clientX, clientY }, screen: screen?.key };
  };
  const forgetTap = () => {
    lastTapRef.current = null;
  };
  const addProduct = (tile: Tile, element?: HTMLElement) => {
    const added = checkout.add(tile);
    if (!added || !selfService || !element) return;
    const main = mainRef.current;
    const target =
      main?.querySelector(`[data-line="${tile.containerId}:${tile.productId}"]`) ??
      main?.querySelector('[data-testid="order-panel"]');
    if (target) fly(element, target, tile.image);
  };
  const signOut = () => {
    checkout.stop();
    leave();
  };
  return (
    <div className="relative h-dvh overflow-hidden bg-background">
      <PosWaveBackdrop className="pointer-events-none absolute inset-y-0 right-0 h-full w-2/5" />
      <main ref={mainRef}>
        <div className="absolute inset-x-8 top-8 bottom-[91px] rounded-2xl bg-card shadow-lg" />
        <div className="contents" onClickCapture={stopSecondTap} role="presentation">
          <Coverable covered={screen !== null}>
            <ProductSearch categories={categories} filter={filter} onFilter={checkout.setFilter} />
            <ProductGrid
              disabled={!mayChangeOrder}
              isSearching={filter.search !== ''}
              left={left}
              onAdd={addProduct}
              tiles={tiles}
            />
          </Coverable>
          {screen?.content}
        </div>
        <TillMessage {...checkout} />
        <div className="contents" onClickCapture={forgetTap} role="presentation">
          <OrderRail
            checkout={checkout}
            onCheckout={onCheckout}
            onLockBuyer={selfService ? undefined : checkout.lockBuyer}
            onPickBuyer={onPickBuyer}
            onSignOut={selfService ? signOut : undefined}
          />
        </div>
      </main>
      {layer}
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
