import {
  ApiError,
  canOpenUsers,
  useCatalogOrgans,
  useContainer,
  useDeleteContainer,
  useProductCategories,
  useProductsList,
  useSession,
  useUpdateContainer,
  useVatGroups,
} from '@sudosos/api';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import {
  ContainerDetailContent,
  type ContainerDetailState,
} from '../components/ContainerDetailContent';
import {
  catalogItemRelation,
  isLockedMemberOrgan,
  organDisplayName,
  resolveMemberOrgans,
  resolveWritableOrgans,
} from '../hooks/catalog.pure';

const USER_LOOKUP_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;

export function ContainerDetailView() {
  const { can, user, organs: sessionOrgans } = useSession();
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as { containerId?: string };
  const containerId = params.containerId ? Number.parseInt(params.containerId, 10) : Number.NaN;
  const validId = Number.isInteger(containerId) && containerId > 0;

  const [productSearch, setProductSearch] = useState('');

  const canListProducts = can('get', 'all', 'Product', '*');
  const canListCategories = can('get', 'all', 'ProductCategory', '*');
  const canListVat = can('get', 'all', 'VatGroup', '*');
  const canListOrgans = USER_LOOKUP_ATTRIBUTES.every((attribute) =>
    can('get', 'all', 'User', attribute),
  );
  const canCreateAllProducts = can('create', 'all', 'Product', '*');
  const canCreateOrganProducts = can('create', 'organ', 'Product', '*');

  const containerQuery = useContainer(containerId, validId);
  const organsQuery = useCatalogOrgans(validId && canListOrgans);

  const container = containerQuery.data;
  const memberOrgans = resolveMemberOrgans(sessionOrgans, organsQuery.data);
  const relation = container
    ? catalogItemRelation(container.owner.id, user?.id, memberOrgans)
    : 'all';

  const canEdit = Boolean(container && can('update', relation, 'Container', '*'));
  const canDelete = Boolean(container && can('delete', relation, 'Container', '*'));
  const lockedOrganName =
    container && isLockedMemberOrgan(container.owner.id, memberOrgans)
      ? organDisplayName(container.owner)
      : null;

  const writableProductOrgans = resolveWritableOrgans(
    canCreateAllProducts,
    canCreateOrganProducts,
    organsQuery.data,
    memberOrgans,
  );
  const canCreateProduct =
    canEdit &&
    canListProducts &&
    canListCategories &&
    canListVat &&
    writableProductOrgans.length > 0 &&
    (canCreateAllProducts || canCreateOrganProducts);

  const productsQuery = useProductsList(
    { page: 1, pageSize: 50, productName: productSearch.trim() || undefined },
    validId && canEdit && canListProducts,
  );
  const categoriesQuery = useProductCategories(validId && canCreateProduct);
  const vatGroupsQuery = useVatGroups(validId && canCreateProduct);

  const updateContainer = useUpdateContainer(validId ? containerId : 0);
  const deleteContainer = useDeleteContainer();

  let state: ContainerDetailState = 'loading';
  if (!validId) {
    state = 'not-found';
  } else if (containerQuery.isError) {
    const err = containerQuery.error;
    state =
      err instanceof ApiError && (err.status === 404 || err.status === 403)
        ? 'not-found'
        : 'error';
  } else if (containerQuery.isSuccess) {
    state = 'loaded';
  }

  return (
    <ContainerDetailContent
      availableProducts={productsQuery.data?.records ?? []}
      canCreateProduct={canCreateProduct}
      canDelete={canDelete}
      canEdit={canEdit}
      canListProducts={canListProducts}
      canOpenUsers={canOpenUsers(can)}
      container={container}
      createProductCategories={categoriesQuery.data ?? []}
      createProductOrgans={writableProductOrgans}
      createProductVatGroups={vatGroupsQuery.data ?? []}
      isDeleting={deleteContainer.isPending}
      isSaving={updateContainer.isPending}
      lockedOrganName={lockedOrganName}
      onDelete={async () => {
        await deleteContainer.mutateAsync({ path: { id: containerId } });
        void navigate({ to: '/catalog', search: { tab: 'containers' } });
      }}
      onProductSearchChange={setProductSearch}
      onRetry={() => void containerQuery.refetch()}
      onSave={(body) =>
        updateContainer.mutateAsync({
          path: { id: containerId },
          body,
        })
      }
      productSearch={productSearch}
      state={state}
    />
  );
}
