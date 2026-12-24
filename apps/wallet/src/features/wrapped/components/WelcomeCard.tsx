import { useTranslation } from 'react-i18next';
import { BottleCap } from '../../../components/wrapped/BottleCap';
import { CardFrame, Display, Rise, storyDelay } from './CardParts';
import { ARCHETYPE_ART, type CapArt } from '../../../components/wrapped/wrapped-art';

interface ScatteredCap {
  art: CapArt;
  left: number;
  bottom: number;
  size: number;
  turn: number;
}

const SCATTERED_CAPS: readonly ScatteredCap[] = [
  { art: ARCHETYPE_ART.driver, left: -12, bottom: 42, size: 46, turn: -24 },
  { art: ARCHETYPE_ART.explorer, left: 66, bottom: 52, size: 44, turn: 18 },
  { art: ARCHETYPE_ART.monsterSjaars, left: 28, bottom: 54, size: 40, turn: 10 },
  { art: ARCHETYPE_ART.daytimer, left: 6, bottom: 2, size: 48, turn: 14 },
  { art: ARCHETYPE_ART.allRounder, left: 74, bottom: 6, size: 42, turn: -30 },
  { art: ARCHETYPE_ART.purist, left: 42, bottom: 0, size: 50, turn: -12 },
];

export function WelcomeCard({ year, firstName }: { year: number; firstName: string }) {
  const { t } = useTranslation();
  return (
    <CardFrame>
      <Rise className="text-[1.11em] font-semibold wrap-anywhere">{t('wrapped.welcome.greeting', { name: firstName })}</Rise>
      <Rise order={1}>
        <Display maxHeight={26} text={t('wrapped.welcome.title', { year })} />
      </Rise>
      <div aria-hidden="true" className="pointer-events-none relative -mx-6 flex-1 basis-[28cqb] [container-type:size]">
        {SCATTERED_CAPS.map(({ art, left, bottom, size, turn }, index) => (
          <span
            className="absolute"
            key={art.tone + index}
            style={{ left: `${left}cqi`, bottom: `${bottom}cqb`, rotate: `${turn}deg` }}
          >
            <span className="sudosos-story-drop block" style={storyDelay(350 + index * 90)}>
              <BottleCap shapes={art.shapes} tone={art.tone} className="block" style={{ width: `min(${size}cqi, ${size * 1.15}cqb)` }} />
            </span>
          </span>
        ))}
      </div>
    </CardFrame>
  );
}
