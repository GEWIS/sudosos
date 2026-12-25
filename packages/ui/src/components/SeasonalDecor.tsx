import type { ComponentType, ReactNode } from 'react';
import { cn } from '../lib/cn';
import { useSeason, type Season } from '../themes/season';

interface DecorProps {
  className?: string;
}

const LANDSCAPE_CLASS =
  'absolute bottom-0 left-1/2 w-full min-w-[75rem] -translate-x-1/2 max-sm:left-0 max-sm:min-w-[56rem] max-sm:translate-x-0';

const SNOW_BANK_PATH =
  'M0 20V9C60 2 130 3 190 9S310 16 380 8 500 1 570 7 690 15 760 9 880 2 950 8 1080 15 1200 7V20Z';
const SNOW_CAP_PATH =
  'M0 20C25 9 90 2 190 7S310 15 380 8 500 1 570 7 690 14 760 9 880 2 950 7 1165 8 1200 20Z';
const FAR_HILLS_PATH =
  'M0 160V104C150 54 320 64 480 98S820 144 960 100 1120 64 1200 78V160Z';
const NEAR_HILLS_PATH =
  'M0 160V134C180 98 340 116 520 136S860 122 1000 130 1140 114 1200 120V160Z';
const PINE_PATH = 'M0 0 13 22H7L19 42H10L24 64H3V74H-3V64H-24L-10 42H-19L-7 22H-13Z';

const HEART_PATH = 'M0 6C-8 0-7-6-3.5-6-1.5-6 0-4.5 0-3 0-4.5 1.5-6 3.5-6 7-6 8 0 0 6Z';
const LACE_BANK_PATH = `M0 20V10${'q15-14 30 0'.repeat(40)}V20Z`;
const LACE_CAP_PATH = `M0 20${'q15-32 30 0'.repeat(40)}Z`;

const BALLOONS = [
  { x: 60, y: 130, scale: 6.5, tilt: -12, color: 'fill-season-scene', string: 'M68 168Q92 300 130 420' },
  { x: 200, y: 140, scale: 7, tilt: 12, color: 'fill-season-scene-far', string: 'M191 181Q176 310 130 420' },
  { x: 130, y: 60, scale: 8, tilt: 0, color: 'fill-season-accent', string: 'M130 108Q122 260 130 420' },
  { x: 176, y: 245, scale: 4.5, tilt: 8, color: 'fill-season-accent', string: 'M172 272Q164 350 130 420' },
  { x: 106, y: 215, scale: 5.5, tilt: -4, color: 'fill-season-scene-far', string: 'M108 248Q108 340 130 420' },
];

const FLAG_PATH = 'M-17 0H17L0 34Z';
const BULB_PATH =
  'M-4 8H4C5 13 10 16 10 23 10 29 6 33 0 33S-10 29-10 23C-10 16-5 13-4 8Z';
const SOCKET_PATH = 'M-4.5-1H4.5V8H-4.5Z';
const ZIGZAG_BANK_PATH = `M0 20V14${'l15-12 15 12'.repeat(40)}V20Z`;
const ZIGZAG_CAP_PATH = `M0 20${'l15-18 15 18'.repeat(40)}Z`;

const GARLAND_SPACING = 26;
const GARLAND_SWAGS = [
  { from: 0, to: 340, sag: 3 },
  { from: 340, to: 860, sag: 32 },
  { from: 860, to: 1200, sag: 3 },
];
const GARLAND_STRING_PATH = GARLAND_SWAGS.map(
  ({ from, to, sag }) => `M${from} 1Q${(from + to) / 2} ${1 + sag * 2} ${to} 1`,
).join('');
const GARLAND_ITEMS = GARLAND_SWAGS.flatMap(({ from, to, sag }) => {
  const count = Math.round((to - from) / GARLAND_SPACING);
  return Array.from({ length: count }, (_, index) => {
    const along = (index + 0.5) / count;
    return { x: from + along * (to - from), y: 1 + 4 * sag * along * (1 - along) };
  });
});

const PINES = [
  { x: 92, y: 15, scale: 0.95 },
  { x: 138, y: 34, scale: 0.6 },
  { x: 262, y: 22, scale: 0.7 },
  { x: 884, y: 66, scale: 0.75 },
  { x: 1046, y: 17, scale: 0.85 },
  { x: 1092, y: 2, scale: 0.95 },
  { x: 1140, y: 20, scale: 0.7 },
];

function Drift({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute inset-0 overflow-hidden text-season-drift',
        className,
      )}
    >
      <div className="sudosos-drift" data-depth="far" />
      <div className="sudosos-drift" data-depth="middle" />
      <div className="sudosos-drift" data-depth="near" />
    </div>
  );
}

function WinterScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <svg
        className={LANDSCAPE_CLASS}
        viewBox="0 0 1200 160"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path className="fill-season-scene-far" d={FAR_HILLS_PATH} />
        {PINES.map(({ x, y, scale }) => (
          <path
            className="fill-season-accent"
            d={PINE_PATH}
            key={x}
            transform={`translate(${x} ${y}) scale(${scale})`}
          />
        ))}
        <path className="fill-season-scene" d={NEAR_HILLS_PATH} />
      </svg>
    </div>
  );
}

function Bulb() {
  return (
    <>
      <path className="fill-season-scene-far" d={BULB_PATH} />
      <path className="fill-muted-foreground" d={SOCKET_PATH} />
    </>
  );
}

function PartyScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <svg
        className="absolute top-0 left-1/2 w-full min-w-[75rem] -translate-x-1/2 in-data-page-stage:top-auto in-data-page-stage:bottom-0"
        viewBox="0 0 1200 80"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          className="hidden stroke-muted-foreground in-data-page-stage:block"
          d="M340 0V80M860 0V80"
          strokeWidth="4"
        />
        <path
          className="stroke-muted-foreground"
          d={GARLAND_STRING_PATH}
          fill="none"
          strokeOpacity="0.45"
          strokeWidth="1.5"
        />
        {GARLAND_ITEMS.map(({ x, y }, index) => (
          <g key={x} transform={`translate(${x} ${y}) scale(.68)`}>
            {index % 2 === 0 ? (
              <Bulb />
            ) : (
              <path
                className={index % 4 === 1 ? 'fill-season-scene' : 'fill-season-accent'}
                d={FLAG_PATH}
              />
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

function EdgeLine({ className, path }: DecorProps & { path: string }) {
  return (
    <svg
      aria-hidden="true"
      className={cn('pointer-events-none absolute', className)}
      preserveAspectRatio="none"
      viewBox="0 0 1200 20"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d={path} fill="currentColor" />
    </svg>
  );
}

function HeartBalloons({ className }: DecorProps) {
  return (
    <svg
      className={cn('sudosos-balloons absolute bottom-0 hidden w-64 max-sm:block max-sm:w-20 lg:block', className)}
      viewBox="0 0 260 420"
      xmlns="http://www.w3.org/2000/svg"
    >
      {BALLOONS.map(({ x, y, scale, tilt, color, string }) => (
        <g key={string}>
          <path className="stroke-season-scene" d={string} fill="none" strokeWidth="1.5" />
          <g transform={`translate(${x} ${y}) rotate(${tilt}) scale(${scale})`}>
            <path className={color} d={HEART_PATH} />
            <path
              d="M-4.9-2.4C-4.9-3.8-4.2-4.5-3-4.6"
              fill="none"
              stroke="#FFFFFF"
              strokeLinecap="round"
              strokeOpacity="0.3"
              strokeWidth="0.8"
            />
          </g>
        </g>
      ))}
    </svg>
  );
}

function BalloonScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <HeartBalloons className="left-4" />
      <HeartBalloons className="right-4 -scale-x-100 [animation-delay:-4s]" />
    </div>
  );
}

function SnowBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={SNOW_BANK_PATH} />;
}

function SnowCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={SNOW_CAP_PATH} />;
}

function LaceBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={LACE_BANK_PATH} />;
}

function LaceCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={LACE_CAP_PATH} />;
}

function HeartHeadband({ className }: DecorProps) {
  return (
    <g className={className}>
      <g fill="none" stroke="#A3174A" strokeLinecap="round" strokeWidth="1.2">
        <path d="M9 0C9-4 8-6 6-8M19 0C19-4 20-6 22-8" />
        <path d="M4 1.2Q14-2 24 1.2" strokeWidth="2.4" />
      </g>
      <path d={HEART_PATH} fill="#E0245E" transform="translate(5 -11) rotate(-14) scale(.8)" />
      <path d={HEART_PATH} fill="#E0245E" transform="translate(23 -11) rotate(14) scale(.8)" />
    </g>
  );
}

function ZigzagBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={ZIGZAG_BANK_PATH} />;
}

function ZigzagCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={ZIGZAG_CAP_PATH} />;
}

function JesterHat({ className }: DecorProps) {
  return (
    <g className={className}>
      <path d="M2 1C3-5 0-8-4-7.5-1-14 8-14 12-5V1Z" fill="#F07D1A" />
      <path d="M26 1C25-5 28-8 32-7.5 29-14 20-14 16-5V1Z" fill="#F07D1A" />
      <path d="M7 1C8-6 11-10 14-13 17-10 20-6 21 1Z" fill="#2B62B8" />
      <rect fill="#12306B" height="4" rx="2" width="26" x="1" y="-1.5" />
      <g fill="#FFD84D" stroke="#B57F00" strokeWidth="0.6">
        <circle cx="-4" cy="-6.5" r="1.9" />
        <circle cx="32" cy="-6.5" r="1.9" />
        <circle cx="14" cy="-13.5" r="1.9" />
      </g>
    </g>
  );
}

function SantaHat({ className }: DecorProps) {
  return (
    <g className={className}>
      <path d="M3.5-.5C5-8 11-13.5 18-12.5 24-11.5 28-7 30-1.5L26.5-.5C25-4 23.5-5.5 21.5-6L24-.5Z" fill="#D21F26" />
      <path d="M21.5-6C23.5-5.5 25-4 26.5-.5L24-.5Z" fill="#A3151B" />
      <circle cx="28.6" cy="0" fill="#FFFFFF" r="2.7" />
      <rect fill="#FFFFFF" height="5" rx="2.5" width="25" x="1" y="-2.5" />
    </g>
  );
}

const SEASON_DECOR = {
  christmas: {
    weather: Drift,
    scene: WinterScene,
    bank: SnowBank,
    cap: SnowCap,
    hat: SantaHat,
  },
  carnaval: {
    weather: Drift,
    scene: PartyScene,
    bank: ZigzagBank,
    cap: ZigzagCap,
    hat: JesterHat,
  },
  valentine: {
    weather: Drift,
    scene: BalloonScene,
    bank: LaceBank,
    cap: LaceCap,
    hat: HeartHeadband,
  },
} satisfies Record<Season, Record<string, ComponentType<DecorProps>>>;

export interface SeasonalDecorProps extends DecorProps {
  part: keyof (typeof SEASON_DECOR)[Season];
}

export function SeasonalDecor({ part, className }: SeasonalDecorProps) {
  const season = useSeason();
  if (season === null) return null;
  const Part = SEASON_DECOR[season][part];
  return <Part className={className} />;
}

export function SeasonalStage({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col" data-page-stage="">
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="sticky top-14 h-[calc(100dvh-3.5rem)] max-h-full">
          <SeasonalDecor part="scene" />
        </div>
      </div>
      {children}
    </div>
  );
}
