import { cn } from '@sudosos/ui';
import { ProductImage } from './ProductImage';
import type { Tile } from '../hooks/products.pure';

export const TILE_BUTTON =
  'relative cursor-pointer touch-manipulation transition-[transform,border-color,background-color] duration-100 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:active:scale-100';

export const TILE_IN_ORDER = 'border-2 border-primary';

export function TilePicture({
  tile,
  isTooExpensive,
  className,
}: {
  tile: Tile;
  isTooExpensive: boolean;
  className: string;
}) {
  return (
    <ProductImage
      className={cn(className, isTooExpensive && 'opacity-40')}
      image={tile.image}
      name={tile.name}
    />
  );
}

export function TileCount({ quantity }: { quantity: number }) {
  if (quantity === 0) return null;
  return (
    <span
      aria-hidden="true"
      className="absolute top-1 right-1 z-10 grid min-w-6 place-items-center rounded-full bg-primary px-1.5 py-0.5 text-xs leading-none font-bold text-primary-foreground tabular-nums shadow-sm ring-2 ring-card"
      data-testid="tile-count"
    >
      {quantity}
    </span>
  );
}
