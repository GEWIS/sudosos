import { cn, formatMoney } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { formatDay } from '../hooks/format.pure';
import type {
  BiggestRoundCard as BiggestRoundModel,
  CountAndTotal,
  SpendingCard as SpendingModel,
  TopUpsAndFinesCard as TopUpsAndFinesModel,
  TotalSpentCard as TotalSpentModel,
} from '../hooks/wrapped.pure';
import { CardFrame, Display, Lead, Rise, StickerCap, Unit } from './CardParts';
import { Compared } from './Compared';

const CATEGORY_COLORS = ['bg-wrapped-ink', 'bg-wrapped-tomato', 'bg-wrapped-cobalt', 'bg-wrapped-amber'];
const REST_COLOR = 'bg-wrapped-ink/25';
const SHOWN_GLASSES = 60;

export function TotalSpentCard({ card }: { card: TotalSpentModel }) {
  const { t, i18n } = useTranslation();
  const { year, cents, comparison } = card;
  const centsBefore = comparison ? cents - comparison.difference : 0;
  const highest = Math.max(cents, centsBefore);
  const bars = [
    ...(comparison ? [{ year: comparison.year, cents: centsBefore, color: 'bg-wrapped-ink' }] : []),
    { year, cents, color: 'bg-wrapped-pop' },
  ];
  return (
    <CardFrame>
      <Rise>
        <Lead>{t('wrapped.totalSpent.intro')}</Lead>
        <Display text={formatMoney(cents, i18n.language)} />
      </Rise>
      <div className="flex items-start justify-between gap-3">
        <Rise className="text-[1.11em]" order={1}>
          <Compared comparison={comparison} unit="money" />
        </Rise>
        {card.topPercent === null ? null : (
          <Rise className="-mb-[8cqb]" order={4}>
            <StickerCap title={t('wrapped.topPercent', { percent: card.topPercent.toLocaleString(i18n.language) })} tone="amber" />
          </Rise>
        )}
      </div>
      <Rise className="mt-auto flex h-[46cqb] items-end gap-4" order={2}>
        {bars.map((bar) => (
          <div aria-hidden="true" className="flex h-full max-w-1/2 flex-1 flex-col justify-end gap-1.5" key={bar.year}>
            <span
              className={cn('min-h-2 rounded-2xl', bar.color)}
              style={{ height: `${(bar.cents / highest) * 100}%` }}
            />
            <span className="font-wrapped text-[min(8cqi,5cqb)] leading-none font-black">{bar.year}</span>
          </div>
        ))}
      </Rise>
    </CardFrame>
  );
}

export function SpendingCard({ card }: { card: SpendingModel }) {
  const { t, i18n } = useTranslation();
  const money = (cents: number) => formatMoney(cents, i18n.language);
  const largest = card.categories[0]?.name ?? '';
  const restCents = card.totalCents - card.categories.reduce((total, category) => total + category.cents, 0);
  const parts = [
    ...card.categories.map((category, index) => ({ ...category, color: CATEGORY_COLORS[index]! })),
    ...(restCents > 0 ? [{ id: -1, name: t('wrapped.spending.rest'), cents: restCents, color: REST_COLOR }] : []),
  ];
  return (
    <CardFrame>
      <Rise>
        <Lead>{t('wrapped.spending.intro')}</Lead>
        <Display maxHeight={20} text={largest} />
      </Rise>
      <Rise order={1}>
        <Compared category={largest} comparison={card.comparison} unit="category" />
      </Rise>
      <Rise className="flex flex-1 flex-col justify-center gap-4" order={2}>
        <span aria-hidden="true" className="flex h-[14cqb] gap-1 overflow-hidden rounded-2xl">
          {parts.map((part) => (
            <span className={cn('min-w-1.5', part.color)} key={part.id} style={{ flexGrow: part.cents, flexBasis: 0 }} />
          ))}
        </span>
        <ul className="flex flex-col gap-1.5">
          {parts.map((part) => (
            <li className="flex items-center gap-2.5" key={part.id}>
              <span aria-hidden="true" className={cn('size-4 shrink-0 rounded-full', part.color)} />
              <span className="min-w-0 flex-1 truncate">{part.name}</span>
              <span className="font-semibold tabular-nums">{money(part.cents)}</span>
            </li>
          ))}
        </ul>
      </Rise>
      {card.barCents === null ? null : (
        <Rise className="font-semibold" order={3}>
          {t('wrapped.spending.bar', { amount: money(card.barCents) })}
        </Rise>
      )}
    </CardFrame>
  );
}

export function BiggestRoundCard({ card }: { card: BiggestRoundModel }) {
  const { t, i18n } = useTranslation();
  const glasses = Math.min(card.items, SHOWN_GLASSES);
  const columns = Math.min(10, Math.max(3, Math.ceil(Math.sqrt(glasses * 1.1))));
  return (
    <CardFrame>
      <Rise>
        <Lead>{t('wrapped.biggestRound.intro')}</Lead>
        <Display maxHeight={26} text={card.items.toLocaleString(i18n.language)} />
        <Unit>{t('wrapped.biggestRound.unit', { count: card.items })}</Unit>
        <div className="mt-2">
          <Compared comparison={card.comparison} />
        </div>
      </Rise>
      <div
        aria-hidden="true"
        className="my-auto grid w-full max-w-[min(100%,36cqb)] gap-x-1 gap-y-2"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: glasses }, (_, index) => (
          <Rise key={index} order={1 + index * 0.35}>
            <svg className="w-full" viewBox="26 14 48 66">
              <path d="M33 34H67L63 78H37Z" fill="var(--wrapped-pop)" />
              <path
                d="M35 41A7.5 7.5 0 0 1 31 27.5A8 8 0 0 1 42 22A10 10 0 0 1 59 22.5A8 8 0 0 1 69 30A6.5 6.5 0 0 1 65 41Z"
                fill="var(--wrapped-foam)"
              />
            </svg>
          </Rise>
        ))}
      </div>
      <Rise className="text-[1.11em] font-semibold" order={3}>
        {t('wrapped.biggestRound.detail', {
          amount: formatMoney(card.cents, i18n.language),
          date: formatDay(card.day, i18n.language),
        })}
      </Rise>
    </CardFrame>
  );
}

function CountBlock({ label, value, className }: { label: string; value: CountAndTotal; className: string }) {
  const { i18n } = useTranslation();
  return (
    <div className={cn('flex h-full flex-col justify-between gap-4 rounded-[2rem] p-5', className)}>
      <div>
        <Lead>{label}</Lead>
        <Compared comparison={value.comparison} />
      </div>
      <Display className="text-right" maxHeight={20} maxWidth={66} text={formatMoney(value.cents, i18n.language)} />
    </div>
  );
}

export function TopUpsAndFinesCard({ card }: { card: TopUpsAndFinesModel }) {
  const { t } = useTranslation();
  return (
    <CardFrame className="h-full">
      {card.topUps ? (
        <Rise className="max-h-[60cqb] flex-3">
          <CountBlock
            className="bg-wrapped-pop text-wrapped-pop-ink"
            label={t('wrapped.topUpsAndFines.topUps', { count: card.topUps.count })}
            value={card.topUps}
          />
        </Rise>
      ) : null}
      {card.fines ? (
        <Rise className="max-h-[60cqb] flex-2" order={2}>
          <CountBlock
            className="bg-wrapped-foam text-wrapped-plum"
            label={t('wrapped.topUpsAndFines.fines', { count: card.fines.count })}
            value={card.fines}
          />
        </Rise>
      ) : null}
    </CardFrame>
  );
}
