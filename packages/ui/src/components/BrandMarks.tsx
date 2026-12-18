import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

const GEWIS_CREST_PATH =
  'M76.533,99.883l7.488-24.293H65.016l7.469,24.293H76.533L76.533,99.883z ' +
  'M84.631,73.555l7.49-24.294h-9.504l-4.051,12.147l-4.049-9.105l-4.049,9.105L66.421,49.26h-9.504l7.469,24.294h6.084l4.049-9.105l4.049,9.105L84.631,73.555 ' +
  'M76.533,73.555v-2.014h-4.051v2.014H76.533 ' +
  'M92.73,47.246l1.572-5.056H83.625v-5.077h12.229l1.238-4.049H83.625v-5.056h15.021l1.572-5.056H75.527v24.294H92.73 ' +
  'M73.513,47.246V35.099h-8.119v5.057h3.042v2.035h-4.385L59.33,28.008h9.104v1.007h5.077v-6.063H48.82l7.471,24.294H73.513 ' +
  'M77.541,110.018l9.125,6.063l0.021-0.104l0.084-0.63l0.043-0.608l0.021-0.629l-0.021-0.607l-0.043-0.631l-0.063-0.586l-0.105-0.609l-0.125-0.588l-0.355-1.133l-0.439-1.11l-0.547-1.05l-0.314-0.481l-0.336-0.503l-0.354-0.462l-0.398-0.461l-0.398-0.421l-0.418-0.42l-0.441-0.397l-0.461-0.378l-0.481-0.335l-0.505-0.336l-0.523-0.313l-0.523-0.272l-0.547-0.253l-0.563-0.229l-0.589-0.211l-0.608-0.168l-0.607-0.146l-0.607-0.104l-1.091-0.126l-1.092-0.042l-1.049,0.063l-1.027,0.146l-1.027,0.229l-0.965,0.314l-0.966,0.398l-0.901,0.462l-0.86,0.565l-0.818,0.607l-0.755,0.691l-0.714,0.756l-0.648,0.84l-0.566,0.881l-0.522,0.943l-0.421,1.008l12.505,8.454H71.49l-9.104-6.063l-0.021,0.104l-0.084,0.631l-0.063,0.607l-0.021,0.629l0.021,0.607l0.042,0.607l0.084,0.609l0.084,0.606l0.146,0.588l0.336,1.134l0.439,1.111l0.566,1.025l0.313,0.504l0.335,0.506l0.356,0.461l0.378,0.462l0.396,0.419l0.421,0.42l0.439,0.396l0.482,0.379l0.462,0.336l0.503,0.336l0.522,0.314l0.545,0.271l0.546,0.252l0.565,0.23l0.587,0.209l0.587,0.168l0.608,0.146l0.629,0.104l1.091,0.125l1.07,0.041l1.049-0.063l1.048-0.146l1.008-0.229l0.986-0.313l0.943-0.397l0.9-0.462l0.859-0.566l0.817-0.607l0.776-0.691l0.691-0.775l0.648-0.816l0.588-0.883l0.505-0.943l0.438-1.008l-12.503-8.453h4.03V110.018z';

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
      className={cn('size-9 shrink-0', grayscale && 'grayscale', className)}
      viewBox="0 0 36 36"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path d={BEER_MUG_HANDLE_PATH} fill="#FFAC33" />
      <path d={BEER_MUG_BODY_PATH} fill="#FFCC4D" />
      <path d={BEER_MUG_FLUTES_PATH} fill="#F4900C" />
      <path d={BEER_MUG_FOAM_SHADOW_PATH} fill="#FFAC33" />
      <path d={BEER_MUG_FOAM_PATH} fill="#EEEEEE" />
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
      className={cn('size-9 shrink-0', grayscale && 'grayscale', className)}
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
