import { cn, formatMoney, Skeleton } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Tile } from '../hooks/products.pure';
import { TILE_BUTTON, TILE_IN_ORDER, TileCount, TilePicture } from './tile-parts';

const SKELETON_TILES = 20;

export interface ProductGridProps {
  tiles: readonly Tile[] | undefined;
  failed?: boolean;
  isSearching: boolean;
  left: number | null;
  disabled?: boolean;
  orderQuantities?: ReadonlyMap<string, number>;
  onAdd: (tile: Tile, element?: HTMLElement) => void;
}

function ProductTile({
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
  onAdd: ProductGridProps['onAdd'];
}) {
  const { t, i18n } = useTranslation();
  return (
    <button
      aria-disabled={isTooExpensive}
      className={cn(
        TILE_BUTTON,
        'flex h-[184px] w-full flex-col items-center rounded-xl bg-card p-2 text-center shadow-xs [@media(min-height:900px)]:h-[204px]',
        quantity > 0 ? TILE_IN_ORDER : 'border border-border hover:border-foreground/20',
        isTooExpensive && 'bg-muted shadow-none',
      )}
      data-product={tile.name}
      disabled={disabled}
      onClick={(event) => {
        onAdd(tile, event.currentTarget);
      }}
      type="button"
    >
      <div className="flex h-[92px] w-full shrink-0 items-center justify-center rounded-[9px] bg-muted p-1.5 [@media(min-height:900px)]:h-[108px]">
        <TilePicture className="size-full text-3xl" isTooExpensive={isTooExpensive} tile={tile} />
      </div>
      {tile.featured ? (
        <span className="absolute inset-x-2 top-3 rounded-sm bg-primary py-0.5 text-xs font-bold tracking-wide text-primary-foreground uppercase">
          {t('checkout.products.promo')}
        </span>
      ) : null}
      <TileCount quantity={quantity} />
      <span
        className={cn(
          'mt-1.5 line-clamp-2 grid min-h-8 flex-1 content-center text-sm leading-[1.15] font-semibold wrap-anywhere',
          isTooExpensive && 'text-muted-foreground',
        )}
      >
        {tile.name}
      </span>{' '}
      <span
        className={cn(
          'mt-1 rounded-full bg-muted px-2.5 py-0.5 text-[13.5px] font-bold tabular-nums',
          isTooExpensive ? 'text-muted-foreground' : 'text-foreground',
        )}
      >
        {formatMoney(tile.priceCents, i18n.language)}
      </span>
    </button>
  );
}

function Tiles({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-5 gap-3.5">{children}</div>;
}

function Message({ children }: { children: ReactNode }) {
  return <p className="pt-20 text-center text-xl text-muted-foreground">{children}</p>;
}

function Content({
  tiles,
  failed,
  isSearching,
  left,
  disabled = false,
  orderQuantities,
  onAdd,
}: ProductGridProps) {
  const { t } = useTranslation();
  if (failed) return <Message>{t('checkout.products.failed')}</Message>;
  if (!tiles) {
    return (
      <Tiles>
        <span className="sr-only" role="status">
          {t('checkout.products.loading')}
        </span>
        {Array.from({ length: SKELETON_TILES }, (_, index) => (
          <Skeleton
            className="h-[184px] w-full rounded-xl [@media(min-height:900px)]:h-[204px]"
            key={index}
          />
        ))}
      </Tiles>
    );
  }
  if (tiles.length === 0) {
    return <Message>{t(isSearching ? 'checkout.search.empty' : 'checkout.products.none')}</Message>;
  }
  return (
    <Tiles>
      {tiles.map((tile) => {
        const key = `${tile.containerId}:${tile.productId}`;
        return (
          <ProductTile
            disabled={disabled}
            isTooExpensive={left !== null && tile.priceCents > left}
            key={key}
            onAdd={onAdd}
            quantity={orderQuantities?.get(key) ?? 0}
            tile={tile}
          />
        );
      })}
    </Tiles>
  );
}

export function ProductGrid(props: ProductGridProps) {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t('checkout.products.label')}
      className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain pr-1"
      data-testid="product-grid"
    >
      <Content {...props} />
    </section>
  );
}
