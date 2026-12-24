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
  "relative size-[34px] shrink-0 touch-manipulation rounded-md p-0 after:absolute after:-inset-[5px] after:content-['']";

function imageOf({ pointOfSale }: Order, line: CartLine): string | null {
  const container = pointOfSale?.containers.find(({ id }) => id === line.containerId);
  return container?.products.find(({ id }) => id === line.productId)?.image ?? null;
}

export function OrderLines({ order, left, disabled, onAdd, onRemove }: OrderLinesProps) {
  const { t, i18n } = useTranslation();
  return (
    <ul
      aria-label={t('checkout.order.label')}
      className="-mr-[15px] min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
    >
      {order.lines.map((line) => {
        const isTooExpensive = left !== null && line.unitPriceInclVatCents > left;
        return (
          <li
            className="flex h-[68px] w-[350px] items-center"
            data-line={`${line.containerId}:${line.productId}`}
            data-testid="order-line"
            key={`${line.containerId}:${line.productId}:${line.productRevision}`}
          >
            <ProductImage
              className="size-12 shrink-0 text-xl"
              image={imageOf(order, line)}
              name={line.name}
            />
            <span className="ml-2 line-clamp-2 w-[112px] text-base leading-tight font-semibold wrap-anywhere">
              {line.name}
            </span>
            <Button
              aria-label={t('checkout.order.remove', { product: line.name })}
              className={cn(step, 'ml-1')}
              disabled={disabled}
              onClick={() => onRemove(line)}
            >
              <Minus aria-hidden="true" className="size-5" />
            </Button>
            <span
              className="w-10 text-center text-base font-semibold tabular-nums"
              data-testid="line-count"
            >
              {line.count}
            </span>
            <Button
              aria-disabled={isTooExpensive}
              aria-label={t('checkout.order.add', { product: line.name })}
              className={cn(step, isTooExpensive && 'bg-muted text-muted-foreground hover:bg-muted')}
              disabled={disabled}
              onClick={() => onAdd(line)}
            >
              <Plus aria-hidden="true" className="size-5" />
            </Button>
            <Money
              cents={line.unitPriceInclVatCents * line.count}
              className="ml-auto font-semibold"
              locale={i18n.language}
            />
          </li>
        );
      })}
    </ul>
  );
}
