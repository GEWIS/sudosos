import { formatMoney } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { OrganCard as OrganModel } from '../hooks/wrapped.pure';
import { CardFrame, Display, Lead, Rise, StickerCap } from './CardParts';
import { Compared } from './Compared';
import type { WrappedColor } from '../../../components/wrapped/wrapped-art';

export function OrganCard({ card, stickerTone }: { card: OrganModel; stickerTone: WrappedColor }) {
  const { t, i18n } = useTranslation();
  const facts = [
    { label: t('wrapped.organ.sales'), value: card.sales.toLocaleString(i18n.language) },
    { label: t('wrapped.organ.turnover'), value: formatMoney(card.turnoverCents, i18n.language) },
    { label: t('wrapped.organ.customers'), value: card.customers.toLocaleString(i18n.language) },
  ];
  return (
    <CardFrame>
      <Rise>
        <Lead>{t('wrapped.organ.intro')}</Lead>
        <Display maxHeight={20} text={card.name} />
        <Compared comparison={card.comparison} unit="sales" />
      </Rise>
      {card.rank ? (
        <Rise className="self-end" order={4}>
          <StickerCap
            caption={t('wrapped.organ.rankOf', { sellers: card.rank.sellers })}
            title={t('wrapped.organ.rank', { count: card.rank.place, ordinal: true })}
            tone={stickerTone}
          />
        </Rise>
      ) : null}
      <dl className="mt-auto flex flex-col">
        {facts.map((fact, index) => (
          <Rise className="border-t-3 border-current py-[1.6cqb]" key={fact.label} order={1 + index}>
            <dt className="font-semibold">{fact.label}</dt>
            <dd className="font-wrapped text-[min(15cqi,9cqb)] leading-none font-black text-wrapped-pop">{fact.value}</dd>
          </Rise>
        ))}
      </dl>
    </CardFrame>
  );
}
