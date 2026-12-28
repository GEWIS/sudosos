import { cn, formatMoney, Skeleton } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { Tile } from '../hooks/products.pure';
import type { QuickBuyDock as Dock } from '../hooks/quick-buy.pure';
import { TILE_BUTTON, TILE_IN_ORDER, TileCount, TilePicture } from './tile-parts';

const SPOT_HEIGHT = 'h-[84px] [@media(min-height:900px)]:h-20';

export interface QuickBuyDockProps {
  dock: Dock;
  left: number | null;
  disabled?: boolean;
  orderQuantities?: ReadonlyMap<string, number>;
  onAdd: (tile: Tile, element?: HTMLElement) => void;
}

function DockButton({
  tile,
  quantity,
  isTooExpensive,
  disabled,
  onAdd,
}: {
  tile: Tile;
  quantity: number;
  isTooExpensive: boolean;
  disabled: boolean;
  onAdd: QuickBuyDockProps['onAdd'];
}) {
  const { t, i18n } = useTranslation();
  return (
    <button
      aria-disabled={isTooExpensive}
      aria-label={t('checkout.quickBuy.product', {
        product: tile.name,
        price: formatMoney(tile.priceCents, i18n.language),
      })}
      className={cn(
        TILE_BUTTON,
        'grid size-full place-items-center rounded-[10px] bg-muted',
        quantity > 0 ? TILE_IN_ORDER : 'border border-transparent hover:border-foreground/20',
      )}
      disabled={disabled}
      onClick={(event) => {
        onAdd(tile, event.currentTarget);
      }}
      type="button"
    >
      {tile.image ? (
        <TilePicture className="h-16 w-full px-2" isTooExpensive={isTooExpensive} tile={tile} />
      ) : (
        <span
          className={cn(
            'mx-1.5 line-clamp-2 text-sm leading-[1.15] font-semibold wrap-anywhere',
            isTooExpensive && 'text-muted-foreground opacity-60',
          )}
        >
          {tile.name}
        </span>
      )}
      <TileCount quantity={quantity} />
    </button>
  );
}

export function QuickBuyDock({
  dock,
  left,
  disabled = false,
  orderQuantities,
  onAdd,
}: QuickBuyDockProps) {
  const { t } = useTranslation();
  const isEmpty = dock.tiles.every((tile) => tile === null);
  const label = t(dock.personal ? 'checkout.quickBuy.personal' : 'checkout.quickBuy.popular');
  return (
    <section
      aria-busy={dock.isLoading}
      aria-label={isEmpty ? undefined : label}
      className="-mr-1.5 -mb-4 -ml-2.5 shrink-0 rounded-t-2xl border-2 border-b-0 border-border px-2 pt-2.5 pb-5 [@media(min-height:900px)]:-mb-5 [@media(min-height:900px)]:pb-3"
      data-testid="quick-buy-dock"
    >
      <ol className="grid grid-cols-6 gap-2.5">
        {dock.tiles.map((tile, spot) => {
          const key = tile && `${tile.containerId}:${tile.productId}`;
          return (
            <li className={SPOT_HEIGHT} data-testid="quick-buy-spot" key={spot}>
              {dock.isLoading ? <Skeleton className="size-full rounded-[10px]" /> : null}
              {tile && key ? (
                <DockButton
                  disabled={disabled}
                  isTooExpensive={left !== null && tile.priceCents > left}
                  onAdd={onAdd}
                  quantity={orderQuantities?.get(key) ?? 0}
                  tile={tile}
                />
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
