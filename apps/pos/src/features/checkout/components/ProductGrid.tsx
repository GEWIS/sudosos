import { cn, formatMoney, Skeleton } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Tile } from '../hooks/products.pure';
import { ProductImage } from './ProductImage';

const SKELETON_TILES = 20;

export interface ProductGridProps {
  tiles: readonly Tile[] | undefined;
  failed?: boolean;
  isSearching: boolean;
  left: number | null;
  disabled?: boolean;
  onAdd: (tile: Tile, element?: HTMLElement) => void;
}

function ProductTile({
  tile,
  isTooExpensive,
  disabled,
  onAdd,
}: {
  tile: Tile;
  isTooExpensive: boolean;
  disabled: boolean;
  onAdd: ProductGridProps['onAdd'];
}) {
  const { t, i18n } = useTranslation();
  return (
    <button
      aria-disabled={isTooExpensive}
      className={cn(
        'relative flex h-[200px] w-[145px] cursor-pointer touch-manipulation flex-col items-center rounded-lg border border-border bg-card px-2 pt-3 pb-2 text-center shadow-sm select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:bg-muted disabled:cursor-not-allowed disabled:opacity-60',
        isTooExpensive && 'bg-muted shadow-none',
      )}
      data-product={tile.name}
      disabled={disabled}
      onClick={(event) => onAdd(tile, event.currentTarget)}
      type="button"
    >
      <ProductImage
        className={cn('h-28 w-full text-4xl', isTooExpensive && 'opacity-40')}
        image={tile.image}
        name={tile.name}
      />
      {tile.featured ? (
        <span className="absolute inset-x-0 top-4 bg-primary py-1 text-lg font-bold text-primary-foreground uppercase">
          {t('checkout.products.promo')}
        </span>
      ) : null}
      <span
        className={cn(
          'mt-1.5 line-clamp-2 grid min-h-9 flex-1 content-center text-base leading-[1.1] font-semibold wrap-anywhere',
          isTooExpensive && 'text-muted-foreground',
        )}
      >
        {tile.name}
      </span>{' '}
      <span className={cn('text-sm tabular-nums', isTooExpensive && 'text-muted-foreground')}>
        {formatMoney(tile.priceCents, i18n.language)}
      </span>
    </button>
  );
}

function Tiles({ children }: { children: ReactNode }) {
  return (
    <div className="grid w-[calc(100vw-518px)] grid-cols-[repeat(auto-fill,145px)] justify-between gap-x-[9px] gap-y-4">
      {children}
    </div>
  );
}

function Message({ children }: { children: ReactNode }) {
  return <p className="pt-20 text-center text-xl text-muted-foreground">{children}</p>;
}

function Content({ tiles, failed, isSearching, left, disabled = false, onAdd }: ProductGridProps) {
  const { t } = useTranslation();
  if (failed) return <Message>{t('checkout.products.failed')}</Message>;
  if (!tiles) {
    return (
      <Tiles>
        <span className="sr-only" role="status">
          {t('checkout.products.loading')}
        </span>
        {Array.from({ length: SKELETON_TILES }, (_, index) => (
          <Skeleton className="h-[200px] w-[145px]" key={index} />
        ))}
      </Tiles>
    );
  }
  if (tiles.length === 0) {
    return <Message>{t(isSearching ? 'checkout.search.empty' : 'checkout.products.none')}</Message>;
  }
  return (
    <Tiles>
      {tiles.map((tile) => (
        <ProductTile
          disabled={disabled}
          isTooExpensive={left !== null && tile.priceCents > left}
          key={`${tile.containerId}:${tile.productId}`}
          onAdd={onAdd}
          tile={tile}
        />
      ))}
    </Tiles>
  );
}

export function ProductGrid(props: ProductGridProps) {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t('checkout.products.label')}
      className="absolute top-[143px] right-[418px] bottom-[116px] left-[72px] overflow-x-hidden overflow-y-auto overscroll-contain p-2"
      data-testid="product-grid"
    >
      <Content {...props} />
    </section>
  );
}
