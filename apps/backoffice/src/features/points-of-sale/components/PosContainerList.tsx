import { Button, cn, Collapse, Money } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ChevronRight, X } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { ProductThumbnail } from '../../../lib/ProductThumbnail';
import { personName, type AttachedContainer } from '../hooks/pos.pure';

const ROW =
  '-ml-2 flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm';

function ContainerSummary({ container }: { container: AttachedContainer }) {
  const { t } = useTranslation();

  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <span className="min-w-0 truncate">
        <span className="font-medium text-foreground">{container.name}</span>{' '}
        <span className="ml-1 text-xs text-muted-foreground">{personName(container.owner)}</span>
      </span>{' '}
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
        {container.products
          ? `${t('points-of-sale.containers.products', { count: container.products.length })} · `
          : null}
        {container.public
          ? t('points-of-sale.containers.public')
          : t('points-of-sale.containers.private')}
      </span>
    </span>
  );
}

export interface PosContainerListProps {
  containers: readonly AttachedContainer[];
  openIds: readonly number[];
  trail: readonly BreadcrumbCrumb[];
  canEdit: boolean;
  canOpenContainers: boolean;
  canOpenProducts: boolean;
  canEditContainer: (ownerId: number) => boolean;
  disabled: boolean;
  onToggleOpen: (id: number) => void;
  onRemove: (container: AttachedContainer) => void;
}

export function PosContainerList({
  containers,
  openIds,
  trail,
  canEdit,
  canOpenContainers,
  canOpenProducts,
  canEditContainer,
  disabled,
  onToggleOpen,
  onRemove,
}: PosContainerListProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const linkState = breadcrumbLinkState(trail);

  return (
    <ul className="divide-y divide-border/60">
      {containers.map((container) => {
        const products = container.products ?? [];
        const open = products.length > 0 && openIds.includes(container.id);
        const panelId = `${id}-${container.id}`;

        return (
          <li className="py-1" key={container.id}>
            <div className="flex items-center gap-1">
              {products.length > 0 ? (
                <button
                  aria-controls={open ? panelId : undefined}
                  aria-expanded={open}
                  className={cn(
                    ROW,
                    'group cursor-pointer transition-colors duration-100 hover:bg-muted/50 active:bg-muted/75 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none',
                  )}
                  onClick={() => onToggleOpen(container.id)}
                  type="button"
                >
                  <ChevronRight
                    aria-hidden="true"
                    className={cn(
                      'size-4 shrink-0 text-muted-foreground transition-[rotate,color] duration-200 group-hover:text-foreground motion-reduce:transition-none',
                      open && 'rotate-90',
                    )}
                  />
                  <ContainerSummary container={container} />
                </button>
              ) : (
                <div className={cn(ROW, 'pl-8')}>
                  <ContainerSummary container={container} />
                </div>
              )}
              {canOpenContainers ? (
                <Button
                  asChild
                  className="h-8 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground"
                  size="sm"
                  variant="ghost"
                >
                  <Link
                    params={{ containerId: String(container.id) }}
                    state={linkState}
                    to="/catalog/containers/$containerId"
                  >
                    {canEditContainer(container.owner.id)
                      ? t('points-of-sale.containers.edit')
                      : t('points-of-sale.containers.view')}{' '}
                    <span className="sr-only">{container.name}</span>
                  </Link>
                </Button>
              ) : null}
              {canEdit ? (
                <Button
                  aria-label={t('points-of-sale.actions.remove', { name: container.name })}
                  className="size-8 shrink-0 px-0 text-muted-foreground hover:text-foreground"
                  disabled={disabled}
                  onClick={() => onRemove(container)}
                  size="sm"
                  variant="ghost"
                >
                  <X aria-hidden="true" className="size-4" />
                </Button>
              ) : null}
            </div>
            <Collapse id={panelId} open={open}>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2 pt-2 pb-3">
                {products.map((product) => (
                  <li
                    className={cn(
                      'relative flex min-w-0 flex-col overflow-hidden rounded-lg border border-border/60 bg-muted/30',
                      canOpenProducts &&
                        'transition-[background-color,border-color,scale] duration-100 hover:border-border hover:bg-muted/70 active:scale-[0.98] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring motion-reduce:transition-none motion-reduce:active:scale-100',
                    )}
                    key={product.id}
                  >
                    <ProductThumbnail
                      alt=""
                      className="aspect-[4/3] w-full text-2xl"
                      image={product.image}
                      name={product.name}
                    />
                    <div className="flex flex-1 flex-col justify-between gap-0.5 px-2.5 py-2">
                      {canOpenProducts ? (
                        <Link
                          className="line-clamp-2 text-sm leading-snug font-medium wrap-anywhere text-foreground outline-none after:absolute after:inset-0"
                          params={{ productId: String(product.id) }}
                          state={linkState}
                          title={product.name}
                          to="/catalog/products/$productId"
                        >
                          {product.name}
                        </Link>
                      ) : (
                        <span
                          className="line-clamp-2 text-sm leading-snug font-medium wrap-anywhere text-foreground"
                          title={product.name}
                        >
                          {product.name}
                        </span>
                      )}
                      <Money
                        cents={product.priceCents}
                        className="text-sm font-normal text-muted-foreground"
                        locale={i18n.language}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </Collapse>
          </li>
        );
      })}
    </ul>
  );
}
