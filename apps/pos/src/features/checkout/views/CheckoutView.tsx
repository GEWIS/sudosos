import { Button, PosWaveBackdrop, useFlight, useLongPress } from '@sudosos/ui';
import { Settings } from 'lucide-react';
import { useRef, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Coverable, useIsCovered } from '../../../layouts/covered';
import type { TillWorkspaceProps } from '../../../layouts/workspace';
import { OrderRail } from '../components/OrderRail';
import { ProductGrid } from '../components/ProductGrid';
import { ProductSearch } from '../components/ProductSearch';
import { QuickBuyDock } from '../components/QuickBuyDock';
import { TillMessage } from '../components/TillMessage';
import type { Tile } from '../hooks/products.pure';
import { isMeantForClosedScreen, isSecondTap, type Tap } from '../hooks/second-tap.pure';
import type { Checkout } from '../hooks/useCheckout';

export interface CheckoutViewProps
  extends Pick<TillWorkspaceProps, 'leave' | 'openSettings' | 'openLinkCard'> {
  checkout: Checkout;
  screen?: { key: unknown; content: ReactNode } | null;
  onPickBuyer?: () => void;
  onCheckout?: () => void;
  onPayByCard?: () => void;
  onOpenDiagnostics?: () => void;
}

export function CheckoutView({
  checkout,
  screen = null,
  onPickBuyer,
  onCheckout,
  onPayByCard,
  onOpenDiagnostics,
  leave,
  openSettings,
  openLinkCard,
}: CheckoutViewProps) {
  const { t } = useTranslation();
  const covered = useIsCovered();
  const { pointOfSale, tiles, dock, categories, filter, left, isSaleRunning, mayChangeOrder } = checkout;
  const selfService = pointOfSale.useAuthentication;
  const orderQuantities = new Map(
    checkout.order.lines.map((line) => [`${line.containerId}:${line.productId}`, line.count]),
  );
  const { layer, fly } = useFlight();
  const settingsPress = useLongPress({
    onClick: openSettings,
    onLongPress: () => onOpenDiagnostics?.(),
  });
  const mainRef = useRef<HTMLElement>(null);
  const lastTapRef = useRef<{ tap: Tap; screen: unknown } | null>(null);
  const stopSecondTap = (event: MouseEvent) => {
    const { detail, timeStamp, clientX, clientY } = event;
    const isPressedByKey = detail === 0;
    if (isPressedByKey) return;
    if (isMeantForClosedScreen(checkout.cardPayment.closedByAnswerAt, event)) {
      event.stopPropagation();
      return;
    }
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
    fly(
      element,
      () =>
        mainRef.current?.querySelector(`[data-cart-thumb="${tile.containerId}:${tile.productId}"]`) ??
        mainRef.current?.querySelector(`[data-line="${tile.containerId}:${tile.productId}"]`) ??
        mainRef.current?.querySelector('[data-testid="order-panel"]') ??
        null,
      tile.image,
    );
  };
  const signOut = () => {
    checkout.stop();
    leave();
  };
  return (
    <div className="relative h-dvh overflow-hidden bg-background">
      <PosWaveBackdrop className="pointer-events-none absolute inset-y-0 right-0 hidden h-full w-2/5 [@media(min-height:900px)]:block" />
      <main
        className="absolute inset-0 grid grid-cols-[minmax(0,1fr)_392px] overflow-hidden bg-card [@media(min-height:900px)]:inset-x-7 [@media(min-height:900px)]:inset-y-6 [@media(min-height:900px)]:rounded-[18px] [@media(min-height:900px)]:border [@media(min-height:900px)]:border-border [@media(min-height:900px)]:shadow-lg"
        data-sudosos-till-card={covered ? undefined : ''}
        ref={mainRef}
      >
        <h1 className="sr-only">{pointOfSale.name}</h1>
        <div
          className="relative flex h-full min-h-0 min-w-0 flex-col gap-4 px-6 pt-5 pb-4 [@media(min-height:900px)]:px-[26px] [@media(min-height:900px)]:pt-[26px] [@media(min-height:900px)]:pb-5"
          data-sudosos-till-pane={covered ? undefined : ''}
        >
          <Button
            aria-label={t('checkout.settings')}
            className="absolute top-5 right-5 z-20 size-11 touch-manipulation rounded-xl border border-border bg-card p-0 text-muted-foreground transition-[transform,background-color] duration-100 hover:bg-muted active:scale-[0.98] motion-reduce:active:scale-100 [@media(min-height:900px)]:top-[26px] [@media(min-height:900px)]:right-6"
            disabled={isSaleRunning}
            variant="ghost"
            {...settingsPress}
          >
            <Settings aria-hidden="true" className="size-[22px]" />
          </Button>
          <div
            className="flex min-h-0 flex-1 flex-col gap-4"
            onClickCapture={stopSecondTap}
            role="presentation"
          >
            <Coverable covered={screen !== null}>
              <ProductSearch
                categories={categories}
                filter={filter}
                onFilter={checkout.setFilter}
              />
              <ProductGrid
                disabled={!mayChangeOrder}
                isSearching={filter.search !== ''}
                left={left}
                onAdd={addProduct}
                orderQuantities={orderQuantities}
                tiles={tiles}
              />
              {dock ? (
                <QuickBuyDock
                  disabled={!mayChangeOrder}
                  dock={dock}
                  left={left}
                  onAdd={addProduct}
                  orderQuantities={orderQuantities}
                />
              ) : null}
            </Coverable>
            {screen ? (
              <div className="flex min-h-0 flex-1 flex-col transition-[opacity,transform] duration-150 ease-out motion-safe:starting:translate-y-1.5 motion-safe:starting:opacity-0">
                {screen.content}
              </div>
            ) : null}
          </div>
          <TillMessage {...checkout} />
        </div>
        <div className="contents" onClickCapture={forgetTap} role="presentation">
          <OrderRail
            checkout={checkout}
            onCheckout={onCheckout}
            onLinkCard={selfService ? openLinkCard : undefined}
            onLockBuyer={selfService ? undefined : checkout.lockBuyer}
            onPayByCard={onPayByCard}
            onPickBuyer={onPickBuyer}
            onSignOut={selfService ? signOut : undefined}
          />
        </div>
      </main>
      {layer}
    </div>
  );
}
