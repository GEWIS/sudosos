import { Button, cn, Money } from '@sudosos/ui';
import { Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CartLine } from '../hooks/cart.pure';
import type { Order } from '../hooks/order.pure';
import { ProductImage } from './ProductImage';

export interface OrderLinesProps {
  order: Order;
  left: number | null;
  disabled: boolean;
  onAdd: (line: CartLine) => void;
  onRemove: (line: CartLine) => void;
}

const step =
  "relative size-[34px] shrink-0 touch-manipulation rounded-lg p-0 transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100 after:absolute after:-inset-[5px] after:content-['']";

function imageOf({ pointOfSale }: Order, line: CartLine): string | null {
  const container = pointOfSale?.containers.find(({ id }) => id === line.containerId);
  return container?.products.find(({ id }) => id === line.productId)?.image ?? null;
}

export function OrderLines({ order, left, disabled, onAdd, onRemove }: OrderLinesProps) {
  const { t, i18n } = useTranslation();
  return (
    <ul
      aria-label={t('checkout.order.label')}
      className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
    >
      {order.lines.map((line) => {
        const isTooExpensive = left !== null && line.unitPriceInclVatCents > left;
        return (
          <li
            className="flex h-[68px] w-full items-center border-b border-border/60 last:border-b-0"
            data-line={`${line.containerId}:${line.productId}`}
            data-testid="order-line"
            key={`${line.containerId}:${line.productId}:${line.productRevision}`}
          >
            <div
              className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-card p-1"
              data-cart-thumb={`${line.containerId}:${line.productId}`}
            >
              <ProductImage
                className="size-full text-lg"
                image={imageOf(order, line)}
                name={line.name}
              />
            </div>
            <span className="ml-2.5 line-clamp-2 min-w-0 flex-1 text-[15px] leading-tight font-semibold wrap-anywhere">
              {line.name}
            </span>
            <Button
              aria-label={t('checkout.order.remove', { product: line.name })}
              className={cn(step, 'ml-1.5 border-border bg-card text-foreground hover:bg-background')}
              disabled={disabled}
              onClick={() => onRemove(line)}
              variant="outline"
            >
              <Minus aria-hidden="true" className="size-[18px]" />
            </Button>
            <span
              className="w-9 shrink-0 text-center text-base font-bold tabular-nums"
              data-testid="line-count"
            >
              {line.count}
            </span>
            <Button
              aria-disabled={isTooExpensive}
              aria-label={t('checkout.order.add', { product: line.name })}
              className={cn(
                step,
                isTooExpensive &&
                  'border border-border bg-card text-muted-foreground opacity-60 hover:bg-card',
              )}
              disabled={disabled}
              onClick={() => onAdd(line)}
            >
              <Plus aria-hidden="true" className="size-[18px]" />
            </Button>
            <Money
              cents={line.unitPriceInclVatCents * line.count}
              className="w-[66px] shrink-0 text-right text-[15px] font-bold tabular-nums"
              locale={i18n.language}
            />
          </li>
        );
      })}
    </ul>
  );
}
