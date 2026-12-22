import { useContainer, type ContainerResponse } from '@sudosos/api';
import { useContainerProducts } from '../hooks/useContainerProducts';
import { AddProductsDialog } from './AddProductsDialog';

export interface AddProductsToContainerProps {
  container: ContainerResponse;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddProductsToContainer({
  container,
  open,
  onOpenChange,
}: AddProductsToContainerProps) {
  const containerQuery = useContainer(container.id, open);
  const editor = useContainerProducts(containerQuery.data, open);

  return (
    <AddProductsDialog
      container={containerQuery.data}
      containerName={container.name}
      editor={editor}
      loadFailed={containerQuery.isError}
      onOpenChange={onOpenChange}
      onRetry={() => void containerQuery.refetch()}
      open={open}
    />
  );
}
