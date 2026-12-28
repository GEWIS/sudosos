import type { PointOfSaleWithContainersResponse, ProductResponse } from '@sudosos/api';

export interface Tile {
  containerId: number;
  productId: number;
  name: string;
  priceCents: number;
  image: string | null;
  featured: boolean;
}

export interface ProductFilter {
  categoryId: number | null;
  search: string;
}

export interface Category {
  id: number;
  name: string;
}

const byName = new Intl.Collator('nl', { sensitivity: 'base', numeric: true });

function searchable(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
}

export function tileOf(containerId: number, product: ProductResponse): Tile {
  return {
    containerId,
    productId: product.id,
    name: product.name,
    priceCents: product.priceInclVat.amount,
    image: product.image,
    featured: product.featured,
  };
}

export function visibleProducts(
  pos: PointOfSaleWithContainersResponse,
  filter: ProductFilter,
): Tile[] {
  const search = searchable(filter.search);
  return pos.containers
    .flatMap((container) => container.products.map((product) => ({ container, product })))
    .filter(
      ({ product }) =>
        (filter.categoryId === null || product.category.id === filter.categoryId) &&
        searchable(product.name).includes(search),
    )
    .sort(
      (a, b) =>
        Number(b.product.preferred) - Number(a.product.preferred) ||
        byName.compare(a.product.name, b.product.name) ||
        a.product.id - b.product.id ||
        a.container.id - b.container.id,
    )
    .map(({ container, product }) => tileOf(container.id, product));
}

const LARGEST_TILL_SHOWN_WHOLE = 15;

function minutesOf(timeOfDay: string): number {
  const [hours = 0, minutes = 0] = timeOfDay.split(':').map(Number);
  return hours * 60 + minutes;
}

export function openingCategoryId(
  pos: PointOfSaleWithContainersResponse,
  alcoholStartsAt: string,
  now: Date,
): number | null {
  const productIds = new Set(
    pos.containers.flatMap(({ products }) => products.map(({ id }) => id)),
  );
  if (productIds.size <= LARGEST_TILL_SHOWN_WHOLE) return null;
  const isAlcoholTime =
    now.getHours() * 60 + now.getMinutes() >= minutesOf(alcoholStartsAt);
  const { beforeAlcoholTimeId, fromAlcoholTimeId } = pos.openingCategories;
  const opensOn = !pos.useAuthentication || isAlcoholTime ? fromAlcoholTimeId : beforeAlcoholTimeId;
  return categoriesOf(pos).some(({ id }) => id === opensOn) ? opensOn : null;
}

export function categoriesOf(pos: PointOfSaleWithContainersResponse): Category[] {
  const categories = new Map(
    pos.containers.flatMap(({ products }) =>
      products.map(({ category: { id, name } }) => [id, { id, name }] as const),
    ),
  );
  return [...categories.values()].sort((a, b) => byName.compare(a.name, b.name) || a.id - b.id);
}
