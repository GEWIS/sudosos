import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  FavouriteProductCard as FavouriteProductModel,
  TopProductsCard as TopProductsModel,
  WrappedProduct,
} from '../hooks/wrapped.pure';
import { BottleCap } from '../../../components/wrapped/BottleCap';
import { CardFrame, Display, Rise, StickerCap, storyDelay } from './CardParts';
import { Compared } from './Compared';

function ProductPicture({ product }: { product: WrappedProduct }) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  if (product.image && product.image !== failedImage) {
    return (
      <img
        alt=""
        className="size-full object-cover"
        draggable={false}
        onError={() => setFailedImage(product.image)}
        src={product.image}
      />
    );
  }
  return <span className="font-wrapped text-[min(44cqi,28cqb)] leading-none font-black">{product.name.charAt(0)}</span>;
}

export function FavouriteProductCard({ card }: { card: FavouriteProductModel }) {
  const { t } = useTranslation();
  const { product, place, otherFavouriteBefore } = card;
  return (
    <CardFrame>
      <Rise className="text-[1.11em] font-semibold">{t('wrapped.favouriteProduct.intro')}</Rise>
      <div className="relative mx-auto flex flex-1 items-center">
        <span className="sudosos-story-drop block" style={storyDelay(150)}>
          <BottleCap className="w-[min(74cqi,44cqb)]" tone="tomato">
            <ProductPicture product={product} />
          </BottleCap>
        </span>
        {place === null ? null : (
          <Rise className="absolute -right-3 -bottom-1" order={6}>
            <StickerCap
              caption={t('wrapped.favouriteProduct.placeCaption')}
              title={t('wrapped.favouriteProduct.place', { place })}
              tone="cobalt"
            />
          </Rise>
        )}
      </div>
      <Rise order={2}>
        <Display maxHeight={12} text={product.name} />
        <p className="mt-2 text-[1.11em] font-semibold">{t('wrapped.favouriteProduct.count', { count: product.count })}</p>
        <Compared comparison={card.comparison} />
        {otherFavouriteBefore ? (
          <p className="font-semibold wrap-anywhere">
            {t('wrapped.favouriteProduct.before', { name: otherFavouriteBefore.value, year: otherFavouriteBefore.year })}
          </p>
        ) : null}
      </Rise>
    </CardFrame>
  );
}

export function TopProductsCard({ card }: { card: TopProductsModel }) {
  const { t, i18n } = useTranslation();
  const highest = card.products[0]?.count ?? 1;
  return (
    <CardFrame>
      <Rise>
        <Display maxHeight={15} text={t('wrapped.topProducts.title', { count: card.products.length })} />
      </Rise>
      <ol className="flex flex-1 flex-col justify-evenly gap-[1.2cqb]">
        {card.products.map((product, index) => (
          <li key={product.id}>
            <Rise order={1 + index}>
              <span className="flex items-end justify-between gap-4">
                <span className="line-clamp-2 leading-tight font-semibold wrap-anywhere">{product.name}</span>
                <span className="font-wrapped text-[min(2.25rem,6cqb)] leading-none font-black text-wrapped-pop">
                  {product.count.toLocaleString(i18n.language)}
                </span>
              </span>
              <span className="mt-1 block h-[min(0.75rem,2cqb)] rounded-full bg-current/15">
                <span
                  className="block h-full rounded-full bg-wrapped-pop"
                  style={{ width: `${(product.count / highest) * 100}%` }}
                />
              </span>
            </Rise>
          </li>
        ))}
      </ol>
      <Rise order={6}>
        <p className="font-semibold">
          {t('wrapped.topProducts.total', {
            count: card.distinctProducts,
            items: card.itemCount.toLocaleString(i18n.language),
          })}
        </p>
        <Compared comparison={card.comparison} />
      </Rise>
    </CardFrame>
  );
}
