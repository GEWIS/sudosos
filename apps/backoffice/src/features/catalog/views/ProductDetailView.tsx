import {
  ApiError,
  canOpenUsers,
  useCatalogOrgans,
  useDeleteProduct,
  useDeleteProductImage,
  useProduct,
  useProductCategories,
  useSession,
  useUpdateProduct,
  useUploadProductImage,
  useVatGroups,
} from '@sudosos/api';
import { useNavigate, useParams } from '@tanstack/react-router';
import {
  ProductDetailContent,
  type ProductDetailState,
} from '../components/ProductDetailContent';
import {
  catalogItemRelation,
  isLockedMemberOrgan,
  organDisplayName,
  resolveMemberOrgans,
} from '../hooks/catalog.pure';

const USER_LOOKUP_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;

export function ProductDetailView() {
  const { can, user, organs: sessionOrgans } = useSession();
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as { productId?: string };
  const productId = params.productId ? Number.parseInt(params.productId, 10) : Number.NaN;
  const validId = Number.isInteger(productId) && productId > 0;

  const canListCategories = can('get', 'all', 'ProductCategory', '*');
  const canListVat = can('get', 'all', 'VatGroup', '*');
  const canListOrgans = USER_LOOKUP_ATTRIBUTES.every((attribute) =>
    can('get', 'all', 'User', attribute),
  );

  const productQuery = useProduct(productId, validId);
  const categoriesQuery = useProductCategories(validId && canListCategories);
  const vatGroupsQuery = useVatGroups(validId && canListVat);
  const organsQuery = useCatalogOrgans(validId && canListOrgans);

  const updateProduct = useUpdateProduct(validId ? productId : 0);
  const deleteProduct = useDeleteProduct();
  const uploadImage = useUploadProductImage(validId ? productId : 0);
  const deleteImage = useDeleteProductImage(validId ? productId : 0);

  const product = productQuery.data;
  const memberOrgans = resolveMemberOrgans(sessionOrgans, organsQuery.data);
  const relation = product
    ? catalogItemRelation(product.owner.id, user?.id, memberOrgans)
    : 'all';

  const canEdit = Boolean(product && can('update', relation, 'Product', '*'));
  const canDelete = Boolean(product && can('delete', relation, 'Product', '*'));
  const lockedOrganName =
    product && isLockedMemberOrgan(product.owner.id, memberOrgans)
      ? organDisplayName(product.owner)
      : null;

  let state: ProductDetailState = 'loading';
  if (!validId) {
    state = 'not-found';
  } else if (productQuery.isError) {
    const err = productQuery.error;
    state =
      err instanceof ApiError && (err.status === 404 || err.status === 403)
        ? 'not-found'
        : 'error';
  } else if (productQuery.isSuccess) {
    state = 'loaded';
  }

  return (
    <ProductDetailContent
      canDelete={canDelete}
      canEdit={canEdit}
      canListCategories={canListCategories}
      canOpenUsers={canOpenUsers(can)}
      categories={categoriesQuery.data ?? []}
      isDeleting={deleteProduct.isPending}
      isRemovingImage={deleteImage.isPending}
      isSaving={updateProduct.isPending}
      isUploadingImage={uploadImage.isPending}
      lockedOrganName={lockedOrganName}
      onDelete={async () => {
        await deleteProduct.mutateAsync({ path: { id: productId } });
        void navigate({ to: '/catalog', search: { tab: 'products' } });
      }}
      onRemoveImage={async () => {
        await deleteImage.mutateAsync({ path: { id: productId } });
      }}
      onRetry={() => void productQuery.refetch()}
      onSave={(body) =>
        updateProduct.mutateAsync({
          path: { id: productId },
          body,
        })
      }
      onUploadImage={async (file) => {
        await uploadImage.mutateAsync({
          path: { id: productId },
          body: { file },
        });
      }}
      product={product}
      state={state}
      vatGroups={vatGroupsQuery.data ?? []}
    />
  );
}
