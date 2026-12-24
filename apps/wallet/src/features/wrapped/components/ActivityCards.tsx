import { cn } from '@sudosos/ui';
import { useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { capitalize, formatDay, formatHour, formatMonth, formatWeekday } from '../hooks/format.pure';
import { layoutTally } from '../hooks/tally.pure';
import {
  activeDayCount,
  dateOfDay,
  type PurchasesCard as PurchasesModel,
  type RhythmCard as RhythmModel,
  type StreakCard as StreakModel,
  type YearCard as YearModel,
} from '../hooks/wrapped.pure';
import { BottleCap } from '../../../components/wrapped/BottleCap';
import { CardFrame, Display, Lead, Rise, StickerCap, Unit } from './CardParts';
import { Compared, WasBefore } from './Compared';

const MONTHS = Array.from({ length: 12 }, (_, month) => month);
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const LABELLED_HOURS = [0, 6, 12, 18];

const YEAR_LABEL_WIDTH = 30;
const YEAR_COLUMN = 10;
const YEAR_ROW = 32;
const YEAR_WIDTH = YEAR_LABEL_WIDTH + 31 * YEAR_COLUMN;
const YEAR_HEIGHT = MONTHS.length * YEAR_ROW;

const SHOWN_STREAK_CAPS = 48;

export function PurchasesCard({ card }: { card: PurchasesModel }) {
  const { t, i18n } = useTranslation();
  const tally = layoutTally(card.count);
  return (
    <CardFrame>
      <Rise>
        <Lead>{t('wrapped.purchases.intro')}</Lead>
        <Display maxHeight={26} text={card.count.toLocaleString(i18n.language)} />
      </Rise>
      <div className="flex items-start justify-between gap-3">
        <Rise order={1}>
          <Unit>{t('wrapped.purchases.unit', { count: card.count })}</Unit>
          <div className="mt-2">
            <Compared comparison={card.comparison} />
          </div>
        </Rise>
        {card.topPercent === null ? null : (
          <Rise className="-my-[3cqb]" order={4}>
            <StickerCap title={t('wrapped.topPercent', { percent: card.topPercent.toLocaleString(i18n.language) })} tone="cobalt" />
          </Rise>
        )}
      </div>
      <Rise className="flex min-h-0 flex-1 basis-[30cqb]" order={2}>
        <svg
          aria-hidden="true"
          className="h-full max-h-[50cqb] w-full"
          preserveAspectRatio="xMinYMax meet"
          viewBox={`0 0 ${tally.width} ${tally.height}`}
        >
          <path d={tally.uprights} fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth={1.7} />
          <path d={tally.slashes} fill="none" stroke="var(--wrapped-pop)" strokeLinecap="round" strokeWidth={1.7} />
        </svg>
      </Rise>
    </CardFrame>
  );
}

function dayFromPointer(event: PointerEvent<SVGSVGElement>, year: number): number | null {
  const bounds = event.currentTarget.getBoundingClientRect();
  const scale = Math.min(bounds.width / YEAR_WIDTH, bounds.height / YEAR_HEIGHT);
  const x = (event.clientX - bounds.left) / scale - YEAR_LABEL_WIDTH;
  const y = (event.clientY - bounds.top) / scale;
  const month = Math.floor(y / YEAR_ROW);
  const dayOfMonth = Math.floor(x / YEAR_COLUMN) + 1;
  const date = new Date(Date.UTC(year, month, dayOfMonth));
  if (x < 0 || month > 11 || date.getUTCMonth() !== month) return null;
  return (date.getTime() - Date.UTC(year, 0, 1)) / 86_400_000;
}

export function YearCard({ card }: { card: YearModel }) {
  const { t, i18n } = useTranslation();
  const { year, heatmap, busiestDay, before } = card;
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const shownDay = selectedDay ?? busiestDay;
  const highest = heatmap[busiestDay] ?? 1;
  const dayText = (day: number) =>
    capitalize(
      t('wrapped.year.dayCount', { count: heatmap[day] ?? 0, date: formatDay(dateOfDay(year, day), i18n.language) }),
    );
  return (
    <CardFrame>
      <Rise>
        <Lead>{t('wrapped.year.title')}</Lead>
        <Display maxHeight={13} text={capitalize(formatDay(dateOfDay(year, busiestDay), i18n.language))} />
        {before ? (
          <p className="mt-1 font-semibold">
            {t('wrapped.year.before', {
              count: before.value.count,
              date: formatDay(dateOfDay(before.year, before.value.day), i18n.language),
              year: before.year,
            })}
          </p>
        ) : null}
      </Rise>
      <Rise className="flex min-h-0 flex-1 basis-[45cqb] items-center" order={1}>
        <svg
          aria-label={t('wrapped.year.summary', { count: activeDayCount(heatmap), year })}
          className="h-full max-h-[62cqb] w-full cursor-pointer touch-manipulation"
          data-story-interactive=""
          onPointerUp={(event) => setSelectedDay(dayFromPointer(event, year))}
          preserveAspectRatio="xMinYMin meet"
          role="img"
          viewBox={`0 0 ${YEAR_WIDTH} ${YEAR_HEIGHT}`}
        >
          {MONTHS.map((month) => (
            <text
              className="text-[12px] font-semibold"
              dominantBaseline="central"
              fill="currentColor"
              key={month}
              y={(month + 0.5) * YEAR_ROW}
            >
              {formatMonth(month, i18n.language, 'short').slice(0, 3)}
            </text>
          ))}
          {heatmap.map((count, day) => {
            const date = dateOfDay(year, day);
            const x = YEAR_LABEL_WIDTH + (date.getUTCDate() - 0.5) * YEAR_COLUMN;
            const y = (date.getUTCMonth() + 0.5) * YEAR_ROW;
            return (
              <g key={date.getTime()}>
                <circle
                  cx={x}
                  cy={y}
                  fill={count > 0 && day === busiestDay ? 'var(--wrapped-pop)' : 'currentColor'}
                  opacity={count > 0 ? 1 : 0.45}
                  r={count > 0 ? 3 + 3.6 * Math.sqrt(count / highest) : 1}
                />
                {day === selectedDay ? (
                  <circle cx={x} cy={y} fill="none" r={8.5} stroke="var(--wrapped-pop)" strokeWidth={2} />
                ) : null}
              </g>
            );
          })}
        </svg>
      </Rise>
      <Rise order={2}>
        <p className="font-semibold">{dayText(shownDay)}</p>
        <p className="text-base">{t('wrapped.year.hint')}</p>
      </Rise>
    </CardFrame>
  );
}

function hourRay(hour: number, from: number, to: number): string {
  const angle = ((hour + 0.5) / 24 - 0.25) * 2 * Math.PI;
  const point = (radius: number) => `${100 + radius * Math.cos(angle)} ${100 + radius * Math.sin(angle)}`;
  return `M${point(from)}L${point(to)}`;
}

export function RhythmCard({ card }: { card: RhythmModel }) {
  const { t, i18n } = useTranslation();
  const { before } = card;
  const range = { from: formatHour(card.hour), to: formatHour(card.hour + 1) };
  const highest = card.hours[card.hour] || 1;
  return (
    <CardFrame>
      <Rise>
        <Lead>{t('wrapped.rhythm.day')}</Lead>
        <Display text={capitalize(formatWeekday(card.weekday, i18n.language))} />
        {before ? (
          <WasBefore
            isSame={before.value.weekday === card.weekday}
            value={formatWeekday(before.value.weekday, i18n.language)}
            year={before.year}
          />
        ) : null}
      </Rise>
      <Rise className="flex min-h-0 flex-1 basis-[40cqb] items-center justify-center" order={1}>
        <svg
          aria-label={t('wrapped.rhythm.summary', range)}
          className="h-full max-h-[56cqb] w-full"
          role="img"
          viewBox="0 0 200 200"
        >
          {HOURS.map((hour) => {
            const isFavourite = hour === card.hour;
            const length = ((card.hours[hour] ?? 0) / highest) * 46;
            return (
              <path
                d={hourRay(hour, 34, 34 + length + 0.01)}
                key={hour}
                opacity={length > 0 ? 1 : 0.35}
                stroke={isFavourite ? 'var(--wrapped-pop)' : 'currentColor'}
                strokeLinecap="round"
                strokeWidth={length > 0 ? 8 : 4}
              />
            );
          })}
          <text
            className="font-wrapped text-[21px] font-black"
            dominantBaseline="central"
            fill="var(--wrapped-pop)"
            textAnchor="middle"
            x={100}
            y={100}
          >
            {range.from}
          </text>
          {LABELLED_HOURS.map((hour) => {
            const angle = (hour / 24 - 0.25) * 2 * Math.PI;
            return (
              <text
                className="text-[10px] font-semibold"
                dominantBaseline="central"
                fill="currentColor"
                key={hour}
                textAnchor="middle"
                x={100 + 94 * Math.cos(angle)}
                y={100 + 94 * Math.sin(angle)}
              >
                {hour}
              </text>
            );
          })}
        </svg>
      </Rise>
      <Rise order={2}>
        <Lead>{t('wrapped.rhythm.hour', range)}</Lead>
        {before ? (
          <WasBefore
            isSame={before.value.hour === card.hour}
            value={t('wrapped.rhythm.range', {
              from: formatHour(before.value.hour),
              to: formatHour(before.value.hour + 1),
            })}
            year={before.year}
          />
        ) : null}
      </Rise>
    </CardFrame>
  );
}

export function StreakCard({ card }: { card: StreakModel }) {
  const { t, i18n } = useTranslation();
  const { activeDays, longestRun } = card;
  const headline = longestRun ?? activeDays;
  const kind = longestRun === null ? 'days' : 'run';
  const caps = Math.min(headline, SHOWN_STREAK_CAPS);
  const columns = Math.min(8, Math.max(2, Math.ceil(Math.sqrt(caps))));
  return (
    <CardFrame>
      <Rise>
        <Lead>{t(`wrapped.streak.${kind}Intro`)}</Lead>
        <Display maxHeight={26} text={String(headline)} />
        <Unit>{t(`wrapped.streak.${kind}`, { count: headline })}</Unit>
        <div className="mt-2">
          <Compared comparison={card.comparison} unit={longestRun === null ? 'count' : 'length'} />
        </div>
      </Rise>
      <div
        aria-hidden="true"
        className="my-auto grid w-full max-w-[min(100%,36cqb)] gap-1.5"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: caps }, (_, index) => (
          <Rise className={cn(index % 2 === 0 ? 'rotate-6' : '-rotate-6')} key={index} order={1 + index * 0.4}>
            <BottleCap className="w-full" tone={index === caps - 1 ? 'tomato' : 'bottle'} />
          </Rise>
        ))}
      </div>
      <Rise className="font-semibold" order={3}>
        {longestRun === null ? null : <p>{t('wrapped.streak.activeDays', { count: activeDays })}</p>}
        <p>{t('wrapped.streak.month', { month: capitalize(formatMonth(card.busiestMonth, i18n.language)) })}</p>
      </Rise>
    </CardFrame>
  );
}
