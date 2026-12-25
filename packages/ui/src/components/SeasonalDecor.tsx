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

function SnowBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={SNOW_BANK_PATH} />;
}

function SnowCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={SNOW_CAP_PATH} />;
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
