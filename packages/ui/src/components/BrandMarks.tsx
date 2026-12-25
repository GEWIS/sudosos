import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';
import { GEWIS_CREST_PATH } from './gewis-crest-path';
import { SeasonalDecor } from './SeasonalDecor';

const POS_WAVE_PATH =
  'm624.78,2337.62c-139.64,0-520.82-669.8-605.58-1531.68C-53.34,68.32,65.19,0,624.78,0';

export type GewisCrestProps = ComponentProps<'svg'>;

export function GewisCrest({ className, ...props }: GewisCrestProps) {
  return (
    <svg
      aria-hidden="true"
      className={cn('h-7 w-auto shrink-0', className)}
      fill="none"
      viewBox="47.822 22.952 52.396 104.15"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path d={GEWIS_CREST_PATH} fill="currentColor" />
    </svg>
  );
}

const BEER_MUG_HANDLE_PATH =
  'M31 5.718h-6v4h4s2 0 2 2v12c0 2-2 2-2 2h-4v4h6c2.206 0 4-1.794 4-4v-16c0-2.206-1.794-4-4-4z';

const BEER_MUG_BODY_PATH = 'M27 6H3v26c0 2.209 1.791 4 4 4h16c2.209 0 4-1.791 4-4V6z';

const BEER_MUG_FLUTES_PATH =
  'M8.5 32c-.552 0-1-.447-1-1V15c0-.552.448-1 1-1s1 .448 1 1v16c0 .553-.448 1-1 1zm6.5 0c-.552 0-1-.447-1-1V15c0-.552.448-1 1-1s1 .448 1 1v16c0 .553-.448 1-1 1zm6.5 0c-.553 0-1-.447-1-1V15c0-.552.447-1 1-1s1 .448 1 1v16c0 .553-.447 1-1 1z';

const BEER_MUG_FOAM_SHADOW_PATH =
  'M3 5v7.445c.59.344 1.268.555 2 .555 1.674 0 3.104-1.031 3.701-2.491.35.302.801.491 1.299.491.677 0 1.273-.338 1.635-.853C12.345 11.258 13.583 12 15 12c1.301 0 2.445-.631 3.176-1.593C18.54 11.338 19.44 12 20.5 12c.949 0 1.765-.535 2.188-1.314l.147-.361c.497.271 1.059.439 1.665.439.981 0 1.865-.406 2.5-1.056V5H3z';

const BEER_MUG_FOAM_PATH =
  'M24 0H4C2.343 0 1 1.343 1 3v4c0 2.209 1.791 4 4 4 1.674 0 3.104-1.031 3.701-2.491.35.302.801.491 1.299.491.677 0 1.273-.338 1.635-.853C12.345 9.258 13.583 10 15 10c1.301 0 2.445-.631 3.176-1.593C18.54 9.338 19.44 10 20.5 10c.949 0 1.765-.535 2.188-1.314.398.195.839.314 1.312.314 1.657 0 3-1.343 3-3V3c0-1.657-1.343-3-3-3z';

const BACKOFFICE_LEDGER_BARS_PATH =
  'M8.5 32c-.718 0-1.3-.582-1.3-1.3v-2.8c0-.718.582-1.3 1.3-1.3s1.3.582 1.3 1.3v2.8c0 .718-.582 1.3-1.3 1.3zm6.5 0c-.718 0-1.3-.582-1.3-1.3v-5.6c0-.718.582-1.3 1.3-1.3s1.3.582 1.3 1.3v5.6c0 .718-.582 1.3-1.3 1.3zm6.5 0c-.718 0-1.3-.582-1.3-1.3v-8.4c0-.718.582-1.3 1.3-1.3s1.3.582 1.3 1.3v8.4c0 .718-.582 1.3-1.3 1.3z';

const BACKOFFICE_GROWTH_CURVE_PATH = 'M7.6 22.6Q14.8 20.8 21.3 14.0';

const BACKOFFICE_GROWTH_HEAD_PATH = 'M18.4 13.9L21.6 13.8L21.1 17.0';

export interface BeerMugMarkProps extends ComponentProps<'svg'> {
  grayscale?: boolean;
}

export function BeerMugMark({ grayscale = false, className, ...props }: BeerMugMarkProps) {
  return (
    <svg
      aria-hidden="true"
      className={cn('size-9 shrink-0 overflow-visible', grayscale && 'grayscale', className)}
      viewBox="0 0 36 36"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path d={BEER_MUG_HANDLE_PATH} fill="#FFAC33" />
      <path d={BEER_MUG_BODY_PATH} fill="#FFCC4D" />
      <path d={BEER_MUG_FLUTES_PATH} fill="#F4900C" />
      <path d={BEER_MUG_FOAM_SHADOW_PATH} fill="#FFAC33" />
      <path d={BEER_MUG_FOAM_PATH} fill="#EEEEEE" />
      <SeasonalDecor part="hat" />
    </svg>
  );
}

export function BackofficeBeerMugMark({
  grayscale = false,
  className,
  ...props
}: BeerMugMarkProps) {
  return (
    <svg
      aria-hidden="true"
      className={cn('size-9 shrink-0 overflow-visible', grayscale && 'grayscale', className)}
      viewBox="0 0 36 36"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path d={BEER_MUG_HANDLE_PATH} fill="#FFAC33" />
      <path d={BEER_MUG_BODY_PATH} fill="#FFCC4D" />
      <path d={BACKOFFICE_LEDGER_BARS_PATH} fill="#F4900C" />
      <g
        fill="none"
        stroke="#C81919"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.65"
      >
        <path d={BACKOFFICE_GROWTH_CURVE_PATH} />
        <path d={BACKOFFICE_GROWTH_HEAD_PATH} />
      </g>
      <path d={BEER_MUG_FOAM_SHADOW_PATH} fill="#FFAC33" />
      <path d={BEER_MUG_FOAM_PATH} fill="#EEEEEE" />
      <SeasonalDecor part="hat" />
    </svg>
  );
}

export type PosWaveBackdropProps = ComponentProps<'svg'>;

export function PosWaveBackdrop({ className, ...props }: PosWaveBackdropProps) {
  return (
    <svg
      aria-hidden="true"
      className={cn('text-navbar', className)}
      fill="none"
      preserveAspectRatio="none"
      viewBox="0 0 624.78 2337.62"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path d={POS_WAVE_PATH} fill="currentColor" />
    </svg>
  );
}
