import { Button, cn } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { ContainerProductsEditor } from '../hooks/useContainerProducts';

export interface ContainerProductStatusProps {
  editor: ContainerProductsEditor;
  idleText: string;
  className?: string;
}

export function ContainerProductStatus({
  editor,
  idleText,
  className,
}: ContainerProductStatusProps) {
  const { t } = useTranslation();
  const { failedChange, lastChange } = editor;

  function handleUndo() {
    if (!lastChange) return;
    void editor.onChange({
      kind: lastChange.kind === 'removed' ? 'added' : 'removed',
      product: lastChange.product,
    });
  }

  return (
    <div className={cn('flex min-h-11 min-w-0 items-center gap-1 text-xs sm:min-h-8', className)}>
      <p
        className={cn(
          'line-clamp-2 min-w-0',
          failedChange
            ? 'text-destructive'
            : lastChange
              ? 'font-medium text-foreground'
              : 'text-muted-foreground',
        )}
        role="status"
      >
        {failedChange
          ? t(`catalog.containers.productsCard.failed.${failedChange.kind}`, {
              name: failedChange.product.name,
            })
          : lastChange
            ? t(`catalog.containers.productsCard.changed.${lastChange.kind}`, {
                name: lastChange.product.name,
              })
            : idleText}
      </p>
      {lastChange ? (
        <Button
          className="h-11 shrink-0 sm:h-8"
          onClick={handleUndo}
          size="sm"
          type="button"
          variant="ghost"
        >
          {t('catalog.containers.productsCard.undo')}
        </Button>
      ) : null}
    </div>
  );
}
