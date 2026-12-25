import type { ComponentType, ReactNode } from 'react';
import { cn } from '../lib/cn';
import { useToday } from '../lib/use-today';
import { useSeason, type Season } from '../themes/season';
import { GEWIS_CREST_PATH } from './gewis-crest-path';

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

const BATWING_BANK_PATH = `M0 20V4${'q15 14 30 0'.repeat(40)}V20Z`;
const BATWING_CAP_PATH = `M0 20Q15 20 30 4${'q15 16 30 0'.repeat(38)}Q1185 20 1200 20Z`;
const GHOST_PATH =
  'M-26 36V-8C-26-26-14-36 0-36S26-26 26-8V36L17 28 9 36 0 28-9 36-17 28Z';
const PUMPKIN_RIBS = [
  { x: -21, rx: 11, ry: 15 },
  { x: 21, rx: 11, ry: 15 },
  { x: -12, rx: 12, ry: 18 },
  { x: 12, rx: 12, ry: 18 },
  { x: 0, rx: 10, ry: 19.5 },
];
const PUMPKIN_GRIN_PATH =
  'M-17-2-10-11-5-2Q-11 0-17-2ZM5-2 10-11 17-2Q11 0 5-2ZM-2.5 3 0-1.5 2.5 3ZM-21 4Q-14 8-9 8L-7 11.5-4 8.5H4L7 11.5 9 8Q14 8 21 4 17 16 6 17L4 13.5H-3L-5 17Q-17 16-21 4Z';
const PUMPKIN_GASP_PATH =
  'M-10-9A4 5 0 1 0-10 1 4 5 0 1 0-10-9ZM10-9A4 5 0 1 0 10 1 4 5 0 1 0 10-9ZM0 4A5.5 5 0 1 0 0 14 5.5 5 0 1 0 0 4Z';

const PUMPKINS = [
  { x: 180, y: 122, scale: 1.4, face: PUMPKIN_GASP_PATH },
  { x: 80, y: 104, scale: 2.3, face: PUMPKIN_GRIN_PATH },
  { x: 233, y: 134, scale: 0.8, face: null },
];

const GHOSTS = [
  { x: 176, y: 70, scale: 1.15, tilt: 8 },
  { x: 76, y: 46, scale: 0.75, tilt: -10 },
];

const GRASS = 'l4-10 5 8 5-13 6 12 4-8 6 11';
const GRASS_BANK_PATH = `M0 20V17${GRASS.repeat(40)}V20Z`;
const GRASS_CAP_PATH = `M0 20${GRASS.repeat(40)}Z`;
const BACK_LAWN_PATH = `M0 160V124${'l8-20 10 16 10-26 12 24 8-16 12 22'.repeat(20)}V160Z`;
const FRONT_LAWN_PATH = `M0 160V146${GRASS.repeat(40)}V160Z`;
const EGG_PATH =
  'M0-26C12-26 20-6 20 6 20 18 11 26 0 26S-20 18-20 6C-20-6-12-26 0-26Z';
const EGG_ZIGZAG_PATH = 'M-18 4-12-3-6 4 0-3 6 4 12-3 18 4M-16 12Q0 18 16 12';
const EGG_STRIPES_PATH = 'M-13-10Q0-5 13-10M-18 2Q0 8 18 2M-17 13Q0 19 17 13';
const EGG_SHELL_PATH = 'M-22 2-15-6-8 3 0-6 8 3 15-6 22 2C22 18 12 26 0 26S-22 18-22 2Z';
const TULIP_HEAD_PATH = 'M-9-14-4-8 0-16 4-8 9-14V-3C9 4 4 7 0 7S-9 4-9-3Z';
const RABBIT_EAR_PATH = 'M0 0C-9-10-10-34-3-38 6-37 9-12 6 0Z';
const RABBIT_INNER_EAR_PATH = 'M0-6C-5-14-6-28-2-32 3-30 5-14 4-6Z';

const EGGS = [
  { x: 232, y: 128, tilt: -14, color: 'fill-season-accent', pattern: EGG_ZIGZAG_PATH },
  { x: 292, y: 132, tilt: 12, color: 'fill-[#6AA5DC]', pattern: EGG_STRIPES_PATH },
  { x: 540, y: 134, tilt: -8, color: 'fill-season-glow', pattern: EGG_ZIGZAG_PATH },
  { x: 700, y: 135, tilt: 16, color: 'fill-[#A98BD6]', pattern: EGG_STRIPES_PATH },
  { x: 890, y: 131, tilt: -12, color: 'fill-[#6AA5DC]', pattern: EGG_ZIGZAG_PATH },
  { x: 950, y: 129, tilt: 10, color: 'fill-season-accent', pattern: EGG_STRIPES_PATH },
];

const TULIPS = [
  { x: 40, y: 84, color: 'fill-season-accent' },
  { x: 72, y: 98, color: 'fill-season-glow' },
  { x: 372, y: 100, color: 'fill-season-accent' },
  { x: 400, y: 90, color: 'fill-season-glow' },
  { x: 800, y: 92, color: 'fill-season-glow' },
  { x: 828, y: 102, color: 'fill-season-accent' },
  { x: 1128, y: 96, color: 'fill-season-glow' },
  { x: 1160, y: 82, color: 'fill-season-accent' },
];

const CROWN_POINTS = 'l5-14 5 8 5-10 5 10 5-8 5 14';
const CROWN_BANK_PATH = `M0 20V17${CROWN_POINTS.repeat(40)}V20Z`;
const CROWN_CAP_PATH = `M0 20${CROWN_POINTS.repeat(40)}Z`;

const GABLES = {
  step: 'H7V-7H14V-14H20V-20H30V-14H36V-7H43V0H50',
  bell: 'Q12 0 14-13 25-26 36-13 38 0 50 0',
  spout: 'L20-20H30L50 0',
} as const;

const HOUSE_WIDTH = 50;
const HOUSE_HEIGHTS = [66, 80, 58, 74, 62, 76, 54, 64, 48, 56, 42, 50];
const HOUSE_COLORS = ['fill-season-scene', 'fill-season-scene-far', 'fill-season-accent'];
const HOUSE_GABLES = ['step', 'bell', 'spout', 'bell', 'step'] as const;

const HOUSES = [...HOUSE_HEIGHTS, ...HOUSE_HEIGHTS.toReversed()].map((height, index) => ({
  x: index * HOUSE_WIDTH,
  height,
  color: HOUSE_COLORS[index % HOUSE_COLORS.length],
  gable: GABLES[HOUSE_GABLES[index % HOUSE_GABLES.length]!],
  hasFlag: [1, 6, 16, 21].includes(index),
}));

const BOATS = [
  { x: 330, crew: [-30, -4, 24] },
  { x: 880, crew: [-26, 4, 30] },
];

const ROOFS = 'l24-12 8 4v-5h6v8l10 5h12';
const ROOF_BANK_PATH = `M0 20V17${ROOFS.repeat(20)}V20Z`;
const ROOF_CAP_PATH = `M0 20${ROOFS.repeat(20)}Z`;

const DECK_PRESENTS = [
  { x: -128, y: 0, width: 26, height: 20, color: '#2F7D4F' },
  { x: -98, y: 0, width: 22, height: 28, color: '#8E5BB5' },
  { x: -122, y: -20, width: 18, height: 14, color: '#3F6FB5' },
];

const QUAY_PRESENTS = [
  { x: 868, y: 134, width: 28, height: 26, color: '#C8102E' },
  { x: 898, y: 134, width: 18, height: 36, color: '#3F6FB5' },
  { x: 872, y: 108, width: 19, height: 18, color: '#2F7D4F' },
];

const METAFORUM_HALL = { x: -112, y: -46, width: 224, height: 46 };
const METAFORUM_LANTERNS = [
  { x: -98, y: -58, width: 44, height: 12 },
  { x: 64, y: -58, width: 38, height: 12 },
];
const METAFORUM_WINDOWS = [-100, -89, -78, -67].flatMap((y, row) =>
  Array.from({ length: 11 }, (_, column) => ({ x: -39 + column * 9 + (row % 2) * 3, y })),
);

const FLAG_WAVES = 'q15-10 30 0t30 0';
const FLAG_BANK_PATH = `M0 20V13${FLAG_WAVES.repeat(20)}V20Z`;
const FLAG_CAP_PATH = `M0 20Q10 10 30 10${FLAG_WAVES.repeat(19)}Q1190 10 1200 20Z`;

const FLAG_BANDS = ['#C8102E', '#FFFFFF', '#1E4F9C'];

const FLAGPOLES = [
  { x: 52, top: 34 },
  { x: 930, top: 44 },
  { x: 1070, top: 18 },
];

const FLOWER_ROWS = [
  { y: 146, className: 'fill-season-accent' },
  { y: 153, className: 'fill-white' },
  { y: 160, className: 'fill-season-scene' },
].flatMap(({ y, className }, row) =>
  Array.from({ length: 86 }, (_, index) => ({ x: index * 14 + (row % 2) * 7 + 3, y, className })),
);

const RULER_MARKS = `v-14h2v14h4${'v-7h2v7h4'.repeat(4)}`;
const RULER_PATH = `M0 20V17${RULER_MARKS.repeat(40)}V20Z`;

const PI_PATH = 'M-8-6H8M-4-6V7M4-6V4Q4 7 7 7';
const SIGMA_PATH = 'M7-8H-7L1 0-7 8H7';
const INTEGRAL_PATH = 'M5-9Q0-11 0-5V5Q0 11-5 9';
const LAMBDA_PATH = 'M-6-8Q-3-9-1-4L6 8M0-1-6 8';

const LYING_BOOKS = [
  { x: 64, width: 168, color: 'fill-season-scene' },
  { x: 76, width: 150, color: 'fill-season-accent' },
  { x: 58, width: 160, color: 'fill-[#4E8A62]' },
  { x: 82, width: 134, color: 'fill-[#8265A7]' },
];
const LYING_BOOK_HEIGHT = 19;

const STANDING_BOOKS = [
  { x: 250, height: 84, color: 'fill-[#4E8A62]', symbol: PI_PATH },
  { x: 274, height: 94, color: 'fill-season-accent', symbol: SIGMA_PATH },
  { x: 298, height: 78, color: 'fill-[#8265A7]', symbol: INTEGRAL_PATH },
  { x: 322, height: 88, color: 'fill-season-scene', symbol: LAMBDA_PATH },
];

const CODE_LINES = [
  { x: 10, y: 12, width: 34, color: '#8FB8F0' },
  { x: 20, y: 21, width: 52, color: '#F0B35F' },
  { x: 20, y: 30, width: 40, color: '#9AD6A4' },
  { x: 30, y: 39, width: 58, color: '#8FB8F0' },
  { x: 30, y: 48, width: 30, color: '#E88F8D' },
  { x: 20, y: 57, width: 24, color: '#F0B35F' },
  { x: 10, y: 66, width: 12, color: '#8FB8F0' },
];

const TREE_NODES = [
  { x: 55, y: 14 },
  { x: 31, y: 36 },
  { x: 79, y: 36 },
  { x: 17, y: 58 },
  { x: 45, y: 58 },
  { x: 93, y: 58 },
];

const CLOUD_PUFFS = 'q4-10 16-8q8-10 22-1q14-5 22 9';
const CLOUD_BANK_PATH = `M0 20V17${CLOUD_PUFFS.repeat(20)}V20Z`;
const CLOUD_CAP_PATH = `M0 20${CLOUD_PUFFS.repeat(20)}Z`;
const DAISY_PETALS = [0, 45, 90, 135, 180, 225, 270, 315];
const SUN_RAYS = [-75, -50, -25, 0, 25, 50, 75];

const MEADOW_DAISIES = [
  { x: 40, y: 152, scale: 0.9 },
  { x: 236, y: 158, scale: 1.1 },
  { x: 292, y: 150, scale: 0.8 },
  { x: 540, y: 157, scale: 1 },
  { x: 610, y: 151, scale: 0.8 },
  { x: 700, y: 159, scale: 1.1 },
  { x: 1010, y: 156, scale: 1 },
  { x: 1090, y: 150, scale: 0.8 },
  { x: 1164, y: 158, scale: 1.1 },
];

const FOAM = 'q5-10 10 0 8-17 16 0 6-11 12 0 11-17 22 0';
const FOAM_BANK_PATH = `M0 20V15${FOAM.repeat(20)}V20Z`;
const FOAM_CAP_PATH = `M0 20${FOAM.repeat(20)}Z`;

const FIREWORK_RAYS = Array.from({ length: 12 }, (_, index) => index * 30);
const FIREWORKS = [
  { x: 76, y: 84, scale: 1.25, color: 'text-season-accent', delay: '[animation-delay:-1s]' },
  { x: 190, y: 56, scale: 0.9, color: 'text-[#E0507A]', delay: '[animation-delay:-3s]' },
  { x: 182, y: 180, scale: 1.05, color: 'text-[#4F8FD9]', delay: '[animation-delay:-5s]' },
];

const OLIEBOLLEN = [
  { x: 16, y: -14 },
  { x: 38, y: -14 },
  { x: 60, y: -14 },
  { x: 27, y: -30 },
  { x: 49, y: -30 },
  { x: 38, y: -45 },
];

const PI_DIGIT_BARS = [...'3141592653589793238462643383279502884197']
  .map((digit) => `h4v-${2 + Number(digit)}h22v${2 + Number(digit)}h4`)
  .join('');
const PI_BANK_PATH = `M0 20V16${PI_DIGIT_BARS}V20Z`;
const PI_CAP_PATH = `M0 20${PI_DIGIT_BARS}Z`;

const WHEEL_DIAMETER = 88;
const NUMBER_LINE_START = 62;
const NUMBER_LINE_MARKS = [
  { value: 0, label: '0' },
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: Math.PI, label: 'π' },
  { value: 4, label: '4' },
].map(({ value, label }) => ({ x: NUMBER_LINE_START + value * WHEEL_DIAMETER, label }));
const PI_IN_DIGITS = '3.14159265358979323846264338327950288419716939937510';

const CANDLES = 'h13v-9q2-6 4 0v9h13';
const CANDLE_BANK_PATH = `M0 20V18${CANDLES.repeat(40)}V20Z`;
const CANDLE_CAP_PATH = `M0 20${CANDLES.repeat(40)}Z`;

const GEWIS_FOUNDING_YEAR = 1982;
const CAKE_PRESENTS = [
  { x: 322, y: 150, width: 44, height: 38, color: '#3F6FB5' },
  { x: 372, y: 150, width: 34, height: 52, color: '#2F7D4F' },
  { x: 330, y: 112, width: 30, height: 24, color: '#8E5BB5' },
  { x: 846, y: 150, width: 40, height: 46, color: '#8E5BB5' },
  { x: 892, y: 150, width: 48, height: 32, color: '#3F6FB5' },
];
const PARTY_BALLOONS = [
  { x: 976, y: 62, color: 'fill-season-scene' },
  { x: 1016, y: 36, color: 'fill-season-accent' },
  { x: 1058, y: 58, color: 'fill-[#3F6FB5]' },
  { x: 1016, y: 88, color: 'fill-white' },
];

const INTRO_STUDENTS = [
  { x: 266, height: 58, shirt: '#F07D1A', hair: '#4A2F20', skin: '#E8B48C' },
  { x: 302, height: 64, shirt: '#2B62B8', hair: '#D9A441', skin: '#F0C7A4' },
  { x: 338, height: 55, shirt: '#F07D1A', hair: '#22262B', skin: '#A8704A' },
  { x: 374, height: 61, shirt: '#C8443C', hair: '#8A4B2A', skin: '#E8B48C' },
];
const TENT_STRIPES = [-75, -25, 25, 75];
const ATLAS_FLOORS = [0, 1, 2, 3, 4, 5, 6];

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

function HauntedCorner({ className }: DecorProps) {
  return (
    <div className={cn('absolute bottom-0 hidden w-64 max-sm:block max-sm:w-36 lg:block', className)}>
      <svg
        className="sudosos-ghosts mb-4 w-full overflow-visible"
        viewBox="0 0 260 120"
        xmlns="http://www.w3.org/2000/svg"
      >
        {GHOSTS.map(({ x, y, scale, tilt }) => (
          <g key={x} transform={`translate(${x} ${y}) rotate(${tilt}) scale(${scale})`}>
            <path className="fill-season-accent" d={GHOST_PATH} />
            <g fill="#3B2458">
              <ellipse cx="-9" cy="-10" rx="3.5" ry="5" />
              <ellipse cx="9" cy="-10" rx="3.5" ry="5" />
              <ellipse cx="0" cy="5" rx="4" ry="6" />
            </g>
          </g>
        ))}
      </svg>
      <svg className="w-full" viewBox="0 0 260 152" xmlns="http://www.w3.org/2000/svg">
        {PUMPKINS.map(({ x, y, scale, face }) => (
          <g key={x} transform={`translate(${x} ${y}) scale(${scale})`}>
            {PUMPKIN_RIBS.map((rib) => (
              <ellipse
                className="fill-season-scene stroke-season-scene-far"
                cx={rib.x}
                key={rib.x}
                rx={rib.rx}
                ry={rib.ry}
                strokeWidth="1.2"
              />
            ))}
            <path
              d="M-5-17Q-2-19-2.5-23-3-27-7-29L-3-32Q3-29 3-23 3-19 6-17 0-14.5-5-17Z"
              fill="#4E7A3A"
            />
            {face ? <path className="fill-season-glow" d={face} /> : null}
          </g>
        ))}
      </svg>
    </div>
  );
}

function HauntedScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <HauntedCorner className="left-4" />
      <HauntedCorner className="right-4 -scale-x-100" />
    </div>
  );
}

function Rabbit() {
  return (
    <g transform="translate(150 92)">
      <g fill="#C9AE94">
        <path d={RABBIT_EAR_PATH} transform="translate(-9 -9) rotate(-10)" />
        <path d={RABBIT_EAR_PATH} transform="translate(5 -9) rotate(16)" />
        <ellipse cy="46" rx="25" ry="32" />
        <ellipse rx="20" ry="17" />
      </g>
      <g fill="#F2B5C0">
        <path d={RABBIT_INNER_EAR_PATH} transform="translate(-9 -9) rotate(-10)" />
        <path d={RABBIT_INNER_EAR_PATH} transform="translate(5 -9) rotate(16)" />
      </g>
      <ellipse cy="46" fill="#EADBCB" rx="14" ry="22" />
      <ellipse cy="7" fill="#EADBCB" rx="9" ry="6.5" />
      <g fill="#3B2A20">
        <circle cx="-8" cy="-3" r="2.4" />
        <circle cx="8" cy="-3" r="2.4" />
      </g>
      <path d="M-3 3H3L0 6.5Z" fill="#D9708A" />
    </g>
  );
}

function HatchingChick() {
  return (
    <g transform="translate(1050 118)">
      <circle cy="-14" fill="#FFD23F" r="19" />
      <path d="M-3-33C-6-39-2-41 0-36 2-42 6-39 3-33Z" fill="#FFD23F" />
      <g fill="#3B2A20">
        <circle cx="-7" cy="-17" r="2.4" />
        <circle cx="7" cy="-17" r="2.4" />
      </g>
      <path d="M-5-12H5L0-6Z" fill="#F08A24" />
      <path className="fill-[#6AA5DC]" d={EGG_SHELL_PATH} />
      <path
        d="M-20 12Q0 19 20 12"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.7"
        strokeWidth="3"
      />
    </g>
  );
}

function SpringScene({ className }: DecorProps) {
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
        <path className="fill-season-scene-far" d={BACK_LAWN_PATH} />
        {TULIPS.map(({ x, y, color }) => (
          <g key={x} transform={`translate(${x} ${y})`}>
            <path className="stroke-season-scene" d="M0 4V70" fill="none" strokeWidth="3.5" />
            <path className="fill-season-scene" d="M0 52C-13 44-14 30-13 22-5 32-1 38 0 52Z" />
            <path className={color} d={TULIP_HEAD_PATH} />
          </g>
        ))}
        <Rabbit />
        <HatchingChick />
        {EGGS.map(({ x, y, tilt, color, pattern }) => (
          <g key={x} transform={`translate(${x} ${y}) rotate(${tilt})`}>
            <path className={color} d={EGG_PATH} />
            <path
              d={pattern}
              fill="none"
              stroke="#FFFFFF"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeOpacity="0.8"
              strokeWidth="2.5"
            />
          </g>
        ))}
        <path className="fill-season-scene" d={FRONT_LAWN_PATH} />
      </svg>
    </div>
  );
}

function CanalHouse({ x, height, color, gable, hasFlag }: (typeof HOUSES)[number]) {
  return (
    <g transform={`translate(${x} ${144 - height})`}>
      {hasFlag ? (
        <g>
          <path className="stroke-muted-foreground" d="M25-18V-46" fill="none" strokeWidth="1.5" />
          <path d="M26-46Q38-50 50-43 38-45 26-42Z" fill="#F57C00" />
          <path d="M26-41H48V-36H26Z" fill="#C8102E" />
          <path d="M26-36H48V-31H26Z" fill="#FFFFFF" />
          <path d="M26-31H48V-26H26Z" fill="#1E4F9C" />
          <path d="M26-41H48V-26H26Z" fill="none" stroke="#A9B4C1" strokeWidth="0.75" />
        </g>
      ) : null}
      <path className={color} d={`M0 ${height}V0${gable}V${height}Z`} />
      {[4, 24, 44].map((y) =>
        y + 14 < height
          ? [9, 21, 33].map((windowX) => (
              <rect
                className="fill-season-glow"
                height="12"
                key={`${windowX}-${y}`}
                rx="1"
                width="8"
                x={windowX}
                y={y}
              />
            ))
          : null,
      )}
    </g>
  );
}

function PartyBoat({ x, crew }: (typeof BOATS)[number]) {
  return (
    <g transform={`translate(${x} 142)`}>
      {crew.map((person) => (
        <g key={person} transform={`translate(${person} 0)`}>
          <g stroke="#FFFFFF" strokeLinejoin="round" strokeWidth="3">
            <path d="M-8 2C-8-9 8-9 8 2Z" />
            <circle cy="-12" r="6" />
            <path d="M-6-15-7-23-3-19 0-25 3-19 7-23 6-15Z" />
          </g>
          <path d="M-8 2C-8-9 8-9 8 2Z" fill="#F57C00" />
          <circle cy="-12" fill="#E8B48C" r="6" />
          <path d="M-6-15-7-23-3-19 0-25 3-19 7-23 6-15Z" fill="#FFC83D" />
        </g>
      ))}
      <path d="M-58-2H58Q54 14 42 14H-44Q-54 12-58-2Z" fill="#1E4F9C" />
      <path d="M-57 2H57L56 6H-55Z" fill="#FFFFFF" />
    </g>
  );
}

function CanalScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <svg
        className={LANDSCAPE_CLASS}
        viewBox="0 0 1200 170"
        xmlns="http://www.w3.org/2000/svg"
      >
        {HOUSES.map((house) => (
          <CanalHouse key={house.x} {...house} />
        ))}
        <path d="M0 144H1200V170H0Z" fill="#6AA5DC" />
        {BOATS.map((boat) => (
          <PartyBoat key={boat.x} {...boat} />
        ))}
        <path
          d={`M0 160${'q15-6 30 0t30 0'.repeat(20)}`}
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity="0.45"
          strokeWidth="2"
        />
      </svg>
    </div>
  );
}

function Present({ x, y, width, height, color }: (typeof QUAY_PRESENTS)[number]) {
  return (
    <g transform={`translate(${x} ${y - height})`}>
      <rect fill={color} height={height} rx="1.5" width={width} />
      <path
        d={`M${width / 2} 0V${height}M0 ${height / 2}H${width}M${width / 2} 0q-9-9-8-2t8 2q9-9 8-2t-8 2`}
        fill="none"
        stroke="#F2B632"
        strokeWidth="2"
      />
    </g>
  );
}

function SaintNicholas() {
  return (
    <g transform="translate(104 0)">
      <path
        d="M17 0V-46C17-55 28-54 26-47 25-43 20-45 22-48"
        fill="none"
        stroke="#E0A21B"
        strokeLinecap="round"
        strokeWidth="2.2"
      />
      <path d="M-13 0-7-27H7L13 0Z" fill="#C8102E" />
      <path d="M-4 0-3-27H3L4 0Z" fill="#FFFFFF" />
      <circle cy="-32" fill="#E8B48C" r="7.5" />
      <path d="M-7.5-32C-9-16 9-16 7.5-32 4-28-4-28-7.5-32Z" fill="#FFFFFF" />
      <path d="M-7.5-36-8.5-45C-8-52-3-56 0-59 3-56 8-52 8.5-45L7.5-36Z" fill="#C8102E" />
      <path d="M0-55V-39M-4-48H4" fill="none" stroke="#FFD45C" strokeWidth="2" />
      <path d="M-7.5-38H7.5V-35.5H-7.5Z" fill="#FFD45C" />
    </g>
  );
}

function Steamboat() {
  return (
    <g transform="translate(210 118)">
      <g className="fill-season-accent">
        <circle cx="-24" cy="-98" r="8" />
        <circle cx="-42" cy="-104" r="11" />
        <circle cx="-66" cy="-104" r="14" />
      </g>
      <path d="M-14-46H10V-88H-14Z" fill="#8C1D2B" />
      <path d="M-14-80H10V-71H-14Z" fill="#FFD45C" />
      <rect fill="#E6D3C3" height="26" rx="2" width="128" x="-66" y="-26" />
      <rect fill="#F0E2D6" height="20" rx="2" width="82" x="-44" y="-46" />
      <g className="fill-season-glow" stroke="#8C1D2B" strokeWidth="1.5">
        {[-52, -30, -8, 14, 36].map((x) => (
          <rect height="11" key={x} rx="1.5" width="14" x={x} y="-19" />
        ))}
        {[-34, -10, 14].map((x) => (
          <rect height="9" key={x} rx="1.5" width="14" x={x} y="-41" />
        ))}
      </g>
      {DECK_PRESENTS.map((present) => (
        <Present key={`${present.x}${present.y}`} {...present} />
      ))}
      <SaintNicholas />
      <path d="M-152-4H156Q150 24 132 44H-130Q-150 22-152-4Z" fill="#8C1D2B" />
      <path d="M-152-4H156L155 3H-151Z" fill="#FFD45C" />
      <g className="fill-season-glow">
        {[-110, -70, -30, 10, 50, 90].map((x) => (
          <circle cx={x} cy="15" key={x} r="5" />
        ))}
      </g>
    </g>
  );
}

function MetaForum() {
  return (
    <g transform="translate(1032 130)">
      <path
        d="M-34-54V-46M-10-54V-46M14-54V-46M38-54V-46M58-54V-46"
        stroke="#9AA6B0"
        strokeWidth="3"
      />
      <rect fill="#7F9BB0" height="52" width="110" x="-44" y="-106" />
      <rect fill="#C8642B" height="13" width="26" x="34" y="-106" />
      <g className="fill-season-glow">
        {METAFORUM_WINDOWS.filter(({ x, y }) => x < 30 || y > -92).map(({ x, y }) => (
          <rect height="7" key={`${x}-${y}`} width="3.5" x={x} y={y} />
        ))}
      </g>
      <g className="fill-season-scene-far" stroke="#22262B" strokeWidth="2">
        {METAFORUM_LANTERNS.map((lantern) => (
          <rect key={lantern.x} {...lantern} />
        ))}
        <rect {...METAFORUM_HALL} />
      </g>
      <path d="M-111-45H111V-40H-111ZM-111-10H111V-2H-111Z" fill="#F7D417" />
      <path
        d={Array.from({ length: 15 }, (_, bay) => `M${-98 + bay * 14}-46V0`).join('')}
        fill="none"
        stroke="#22262B"
        strokeWidth="1.4"
      />
    </g>
  );
}

function ShoeWithCarrot() {
  return (
    <g transform="translate(1164 130)">
      <path d="M8-20 22-46" stroke="#F57C00" strokeLinecap="round" strokeWidth="8" />
      <path
        d="M22-46 20-58M22-46 28-57M22-46 33-52"
        fill="none"
        stroke="#4E9A46"
        strokeLinecap="round"
        strokeWidth="3"
      />
      <path d="M-10 0C-14-12-2-16 4-22L8-28H22V0Z" fill="#6B3E26" />
      <path d="M-12-3H22V0H-11Z" fill="#3E2314" />
    </g>
  );
}

function SteamboatScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <svg
        className={LANDSCAPE_CLASS}
        viewBox="0 0 1200 170"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          className="fill-season-scene-far"
          d={`M0 170V142${'q15-10 30 0t30 0'.repeat(20)}V170Z`}
        />
        <Steamboat />
        <path d="M868 134H1200V170H868Z" fill="#8A7468" />
        <path d="M862 130H1200V138H862Z" fill="#A89083" />
        <MetaForum />
        {QUAY_PRESENTS.map((present) => (
          <Present key={`${present.x}${present.y}`} {...present} y={present.y - 4} />
        ))}
        <ShoeWithCarrot />
        <path
          className="fill-season-scene"
          d={`M0 170V154${'q20-10 40 0t40 0'.repeat(15)}V170Z`}
        />
      </svg>
    </div>
  );
}

function DutchFlag() {
  return (
    <>
      {FLAG_BANDS.map((color, band) => (
        <path
          d="M0 0q21-9 42 0t42 0v14q-21 9-42 0t-42 0z"
          fill={color}
          key={color}
          transform={`translate(0 ${band * 14})`}
        />
      ))}
      <path d="M0 0q21-9 42 0t42 0v42q-21 9-42 0t-42 0z" fill="none" stroke="#A9B4C1" />
    </>
  );
}

function LiberationFire() {
  return (
    <g transform="translate(236 0)">
      <path d="M0 14C24 40 30 56 24 74 20 88-20 88-24 74-30 58-14 50-12 34-4 40-2 28 0 14Z" fill="#F57C00" />
      <path
        className="fill-season-glow"
        d="M2 42C14 56 18 66 14 76 10 86-12 86-14 76-16 66-6 62-5 52 0 56 2 50 2 42Z"
      />
      <path d="M-38 80H38Q34 102 12 104H-12Q-34 102-38 80Z" fill="#8894A3" />
      <path d="M-41 77H41V84H-41Z" fill="#A9B4C1" />
      <path d="M-9 104H9L15 146H-15Z" fill="#8894A3" />
    </g>
  );
}

function LiberationScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <svg
        className={LANDSCAPE_CLASS}
        viewBox="0 0 1200 170"
        xmlns="http://www.w3.org/2000/svg"
      >
        {FLAGPOLES.map(({ x, top }) => (
          <g key={x} transform={`translate(${x} ${top})`}>
            <path d={`M0-6V${146 - top}`} fill="none" stroke="#8894A3" strokeWidth="3" />
            <circle cy="-8" fill="#F2B632" r="4" />
            <DutchFlag />
          </g>
        ))}
        <LiberationFire />
        <path className="fill-season-scene-far" d="M0 170V142Q300 134 600 141T1200 138V170Z" />
        {FLOWER_ROWS.map(({ x, y, className: color }) => (
          <circle className={color} cx={x} cy={y} key={`${x}-${y}`} r="4" />
        ))}
      </svg>
    </div>
  );
}

function BookStack() {
  return (
    <g>
      {LYING_BOOKS.map(({ x, width, color }, index) => {
        const y = 150 - (index + 1) * LYING_BOOK_HEIGHT;
        return (
          <g key={color} transform={`translate(${x} ${y})`}>
            <rect className={color} height={LYING_BOOK_HEIGHT} rx="3" width={width} />
            <path d={`M${width} 3.5H10V15.5H${width}Z`} fill="#F7F1E3" />
            <path d={`M14 7.5H${width}M14 11.5H${width}`} stroke="#D8CDB4" strokeWidth="1" />
          </g>
        );
      })}
      {STANDING_BOOKS.map(({ x, height, color, symbol }) => (
        <g key={x} transform={`translate(${x} ${150 - height})`}>
          <rect className={color} height={height} rx="2.5" width="22" />
          <path d={`M3 9H19M3 ${height - 9}H19`} stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="2" />
          <path
            d={symbol}
            fill="none"
            stroke="#FFFFFF"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.2"
            transform={`translate(11 ${height / 2}) scale(.85)`}
          />
        </g>
      ))}
    </g>
  );
}

function BinaryTreeBoard() {
  return (
    <g transform="translate(788 54)">
      <path d="M16 78 6 98M94 78 104 98" stroke="#A0764F" strokeLinecap="round" strokeWidth="4" />
      <rect fill="#2F4A3F" height="78" rx="3" stroke="#A0764F" strokeWidth="4" width="110" />
      <path
        d="M55 14 31 36M55 14 79 36M31 36 17 58M31 36 45 58M79 36 93 58"
        stroke="#E9F2EC"
        strokeWidth="1.8"
      />
      {TREE_NODES.map(({ x, y }) => (
        <circle cx={x} cy={y} fill="#2F4A3F" key={`${x}-${y}`} r="6" stroke="#E9F2EC" strokeWidth="1.8" />
      ))}
    </g>
  );
}

function Laptop() {
  return (
    <g transform="translate(932 62)">
      <rect fill="#5B6676" height="84" rx="5" width="132" />
      <rect fill="#1D2533" height="74" rx="2" width="122" x="5" y="5" />
      {CODE_LINES.map(({ x, y, width, color }) => (
        <rect fill={color} height="4" key={y} rx="2" width={width} x={x} y={y} />
      ))}
      <path d="M-14 82H146L140 88H-8Z" fill="#8A95A5" />
    </g>
  );
}

function CoffeeMug() {
  return (
    <g transform="translate(1108 112)">
      <path
        d="M9-8q-6-7 0-13t0-13M22-8q-6-7 0-13t0-13"
        fill="none"
        stroke="#A9B4C1"
        strokeLinecap="round"
        strokeOpacity="0.7"
        strokeWidth="2.5"
      />
      <path d="M30 8H36Q44 8 44 16T36 25H29" fill="none" stroke="#D0605E" strokeWidth="5" />
      <path d="M0 0H32V31Q32 38 25 38H7Q0 38 0 31Z" fill="#D0605E" />
      <path d="M3 0H29V4H3Z" fill="#5A3A25" />
    </g>
  );
}

function StudyScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <svg
        className={LANDSCAPE_CLASS}
        viewBox="0 0 1200 170"
        xmlns="http://www.w3.org/2000/svg"
      >
        <BookStack />
        <BinaryTreeBoard />
        <Laptop />
        <CoffeeMug />
        <g transform="translate(520 143)">
          <path d="M0-4H92V4H0Z" fill="#F2B632" />
          <path d="M92-4 108 0 92 4Z" fill="#F3DEC2" />
          <path d="M103-1.3 108 0 103 1.3Z" fill="#3B2A20" />
          <path d="M-12-4H-4V4H-12Z" fill="#E88F9F" />
          <path d="M-4-4H0V4H-4Z" fill="#A9B4C1" />
        </g>
        <path className="fill-season-scene-far" d="M0 150H1200V170H0Z" />
        <path d="M0 150H1200V154H0Z" fill="#FFFFFF" fillOpacity="0.2" />
      </svg>
    </div>
  );
}

function Daisy({ x, y, scale }: (typeof MEADOW_DAISIES)[number]) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      {DAISY_PETALS.map((angle) => (
        <ellipse
          cy="-5"
          fill="#FFFFFF"
          key={angle}
          rx="2.1"
          ry="3.6"
          stroke="#D9DEE6"
          strokeWidth="0.5"
          transform={`rotate(${angle})`}
        />
      ))}
      <circle fill="#F7C531" r="2.8" />
    </g>
  );
}

function Sunrise() {
  return (
    <g transform="translate(930 128)">
      {SUN_RAYS.map((angle) => (
        <path
          className="fill-season-accent"
          d="M-6-58H6L10-88H-10Z"
          key={angle}
          transform={`rotate(${angle})`}
        />
      ))}
      <circle className="fill-season-glow" r="48" />
    </g>
  );
}

function Windmill() {
  return (
    <g transform="translate(140 138)">
      <path d="M-19 0-12-56H12L19 0Z" fill="#9A7156" />
      <path d="M-15.5-30H15.5L16.5-22H-16.5Z" fill="#F3E9DA" />
      <path d="M-14-54Q-12-72 0-72T14-54Z" fill="#4C5B6B" />
      <path d="M-5 0V-14Q0-19 5-14V0Z" fill="#4C5B6B" />
      {[20, 110, 200, 290].map((angle) => (
        <g key={angle} transform={`translate(0 -62) rotate(${angle})`}>
          <path d="M1-8H10V-46H1Z" fill="#F3E9DA" stroke="#6B4E37" strokeWidth="1.2" />
          <path d="M1-17H10M1-27H10M1-37H10" stroke="#6B4E37" strokeWidth="1" />
          <path d="M0 0V-48" stroke="#6B4E37" strokeWidth="2.5" />
        </g>
      ))}
      <circle cy="-62" fill="#6B4E37" r="3.5" />
    </g>
  );
}

function Bicycle({ x, color }: { x: number; color: string }) {
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round" transform={`translate(${x} 152)`}>
      <g className="stroke-muted-foreground" strokeWidth="2.6">
        <circle cx="-22" cy="-15" r="14" />
        <circle cx="23" cy="-15" r="14" />
      </g>
      <path
        d="M-22-15H-2L-9-37M-22-15-9-33M-2-15Q6-22 15-36M15-42 23-15"
        stroke={color}
        strokeWidth="3"
      />
      <path d="M-15-39H-4M15-42Q15-48 6-46" stroke="#6B4E37" strokeWidth="3.4" />
    </g>
  );
}

function DawnScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <svg
        className={LANDSCAPE_CLASS}
        viewBox="0 0 1200 170"
        xmlns="http://www.w3.org/2000/svg"
      >
        <Sunrise />
        <path
          className="fill-season-scene-far"
          d="M0 170V126C150 108 300 118 470 128S760 136 900 122 1090 108 1200 118V170Z"
        />
        <Windmill />
        <path
          className="fill-season-scene"
          d="M0 170V138C200 132 380 146 600 142S1000 136 1200 142V170Z"
        />
        <Bicycle color="#2B62B8" x={390} />
        <Bicycle color="#C8443C" x={466} />
        {MEADOW_DAISIES.map((daisy) => (
          <Daisy key={daisy.x} {...daisy} />
        ))}
      </svg>
    </div>
  );
}

function CalvaryScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <svg
        className={cn(LANDSCAPE_CLASS, 'max-sm:right-0 max-sm:left-auto')}
        viewBox="0 0 1200 170"
        xmlns="http://www.w3.org/2000/svg"
      >
        <circle className="fill-season-glow" cx="930" cy="102" r="62" />
        <path
          className="stroke-season-accent"
          d="M930 120V30M910 52H950M868 126V56M853 72H883M992 126V56M977 72H1007"
          fill="none"
          strokeWidth="5"
        />
        <path
          className="fill-season-scene-far"
          d="M0 170V142C220 124 420 132 620 140S820 98 930 98 1080 124 1200 134V170Z"
        />
        <path
          className="fill-season-scene"
          d="M0 170V154C240 142 480 152 720 154S1050 144 1200 150V170Z"
        />
      </svg>
    </div>
  );
}

function Firework({ x, y, scale, color, delay }: (typeof FIREWORKS)[number]) {
  return (
    <g className={color} transform={`translate(${x} ${y}) scale(${scale})`}>
      <g className={cn('sudosos-firework', delay)} fill="currentColor" stroke="currentColor">
        {FIREWORK_RAYS.map((angle) => (
          <g key={angle} transform={`rotate(${angle})`}>
            <path d="M0-14V-34" strokeLinecap="round" strokeWidth="2.6" />
            <circle cy="-44" r="1.8" stroke="none" />
          </g>
        ))}
      </g>
    </g>
  );
}

function FireworkCorner({ className }: DecorProps) {
  return (
    <svg
      className={cn('absolute bottom-36 hidden w-64 max-sm:block max-sm:w-36 lg:block', className)}
      viewBox="0 0 260 250"
      xmlns="http://www.w3.org/2000/svg"
    >
      {FIREWORKS.map((firework) => (
        <Firework key={firework.x} {...firework} />
      ))}
    </svg>
  );
}

function Evoluon() {
  return (
    <g transform="translate(130 152)">
      <path
        className="stroke-season-scene"
        d="M-44-48-24 0M44-48 24 0M-22-44-12 0M22-44 12 0"
        fill="none"
        strokeWidth="4"
      />
      <path className="fill-season-scene" d="M-96-60A135 135 0 0 1 96-60 220 220 0 0 1-96-60Z" />
      <path className="fill-season-scene" d="M-14-98H14L10-108H-10Z" />
      <path
        className="stroke-season-glow"
        d="M-81.5-62H81.5"
        fill="none"
        strokeDasharray="7 6"
        strokeWidth="5"
      />
    </g>
  );
}

function LightTower() {
  return (
    <g transform="translate(318 152)">
      <path className="fill-season-scene" d="M-22 0V-104H22V0ZM22 0V-46H86V0ZM-26-104H26V-98H-26Z" />
      <path className="fill-season-glow" d="M-16-122H16V-104H-16Z" />
      <path className="fill-season-scene" d="M-20-127H20V-121H-20ZM-1.5-140H1.5V-127H-1.5Z" />
      <path
        className="stroke-season-glow"
        d="M-11-90V-10M0-90V-10M11-90V-10M32-36H78M32-20H78"
        fill="none"
        strokeDasharray="7 9"
        strokeWidth="5"
      />
    </g>
  );
}

function SaintCatherineChurch() {
  return (
    <g transform="translate(858 152)">
      <path
        className="fill-season-scene"
        d="M-40 0V-78L-27-122-14-78V-52L0-68 14-52V-78L27-122 40-78V0ZM40 0V-40H104L116-20V0Z"
      />
      <g className="fill-season-glow">
        <circle cy="-40" r="8" />
        <path d="M-30-68Q-27-76-24-68V-52H-30ZM24-68Q27-76 30-68V-52H24ZM-5 0V-14Q0-22 5-14V0Z" />
        <path d="M52-26Q55-32 58-26V-10H52ZM70-26Q73-32 76-26V-10H70ZM88-26Q91-32 94-26V-10H88Z" />
      </g>
    </g>
  );
}

function ChampagneGlass({ x, tilt }: { x: number; tilt: number }) {
  return (
    <g transform={`translate(${x} 152) rotate(${tilt})`}>
      <path d="M0-20V-2M-9-1H9" stroke="#9AA6C4" strokeLinecap="round" strokeWidth="2.4" />
      <path d="M-8-56H8L6-28Q0-14-6-28Z" fill="#DCE4F5" />
      <path d="M-7.3-46H7.3L6-28Q0-14-6-28Z" fill="#F2C24A" />
      <g fill="#FFF3CC">
        <circle cx="-2" cy="-30" r="1.3" />
        <circle cx="2.5" cy="-36" r="1.3" />
        <circle cx="-1" cy="-42" r="1.3" />
      </g>
    </g>
  );
}

function NewYearTreats() {
  return (
    <>
      <g transform="translate(1020 152)">
        {OLIEBOLLEN.map(({ x, y }) => (
          <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
            <circle fill="#A8652A" r="12" />
            <path d="M-10-6Q-7-12 0-12T10-6Q6-1 3-4T-3-3-10-6Z" fill="#FFFFFF" />
          </g>
        ))}
        <path d="M-6-6H82L74 0H2Z" fill="#8894A3" />
      </g>
      <ChampagneGlass tilt={-4} x={1122} />
      <ChampagneGlass tilt={4} x={1146} />
    </>
  );
}

function NewYearScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <FireworkCorner className="left-6" />
      <FireworkCorner className="right-6 -scale-x-100" />
      <svg
        className={LANDSCAPE_CLASS}
        viewBox="0 0 1200 170"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          className="fill-season-scene-far"
          d="M0 170V112H34V96H70V120H214V88H252V108H284V126H372V98H410V116H460V130H520V118H566V134H640V122H690V132H752V110H790V94H822V118H960V100H1000V84H1036V108H1090V92H1130V114H1170V102H1200V170Z"
        />
        <Evoluon />
        <LightTower />
        <SaintCatherineChurch />
        <path className="fill-season-scene" d="M0 151H1200V170H0Z" />
        <NewYearTreats />
      </svg>
    </div>
  );
}

function RollingWheel() {
  const radius = WHEEL_DIAMETER / 2;
  const end = NUMBER_LINE_START + Math.PI * WHEEL_DIAMETER;
  return (
    <g fill="none">
      {[NUMBER_LINE_START, (NUMBER_LINE_START + end) / 2].map((x) => (
        <circle
          className="stroke-muted-foreground"
          cx={x}
          cy={150 - radius}
          key={x}
          r={radius - 2}
          strokeDasharray="5 6"
          strokeOpacity="0.5"
          strokeWidth="2"
        />
      ))}
      <circle
        className="fill-season-glow stroke-season-accent"
        cx={end}
        cy={150 - radius}
        r={radius - 2.5}
        strokeWidth="5"
      />
      <path className="stroke-season-scene" d={`M${end} ${150 - WHEEL_DIAMETER + 5}V145`} strokeWidth="3" />
      <circle className="fill-season-scene" cx={end} cy={150 - radius} r="4" />
      <path
        className="stroke-season-accent"
        d={`M${NUMBER_LINE_START} 148H${end}`}
        strokeLinecap="round"
        strokeWidth="5"
      />
    </g>
  );
}

function PiPie() {
  return (
    <g transform="translate(900 150)">
      <g fill="none" stroke="#A9B4C1" strokeLinecap="round" strokeOpacity="0.7" strokeWidth="3">
        <path d="M-34-96q-7-8 0-15t0-15M0-102q-7-8 0-15t0-15M34-96q-7-8 0-15t0-15" />
      </g>
      <path className="fill-season-scene" d="M-80-42C-66-104 66-104 80-42Z" />
      <path
        d={PI_PATH}
        fill="none"
        stroke="#FFE9C4"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.6"
        transform="translate(0 -64) scale(2)"
      />
      <path d="M-82-40H82L64-8H-64Z" fill="#8FA3BD" />
      <path d="M-73-24H73L68-16H-68Z" fill="#FFFFFF" fillOpacity="0.45" />
      <path
        className="stroke-season-scene"
        d={`M-80-41${'q8-9 16 0'.repeat(10)}`}
        fill="#D9A05C"
        strokeWidth="2"
      />
      <path d="M-86-42H86V-37H-86Z" fill="#D9A05C" />
      <path d="M-46-8H46L52 0H-52Z" fill="#6D7F96" />
    </g>
  );
}

function PieSlice() {
  return (
    <g transform="translate(1086 150)">
      <path className="fill-season-accent" d="M-52-10V-34L48-14V-10Z" />
      <path d="M-52-34Q-40-52-24-48L48-14Z" fill="#D9A05C" />
      <path className="fill-season-scene" d="M-58-8V-40Q-52-48-46-40V-10H48V-6H-58Z" />
      <path d="M-74-6H74Q68 0 56 0H-56Q-68 0-74-6Z" fill="#8FA3BD" />
    </g>
  );
}

function PiScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <svg
        className={LANDSCAPE_CLASS}
        viewBox="0 0 1200 176"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path className="fill-season-scene-far" d="M0 150H1200V176H0Z" />
        <RollingWheel />
        <PiPie />
        <PieSlice />
        <g className="fill-foreground font-mono font-semibold" fontSize="13">
          {NUMBER_LINE_MARKS.map(({ x, label }) => (
            <g key={label}>
              <path className="stroke-foreground" d={`M${x} 151V157`} strokeWidth="2" />
              <text textAnchor="middle" x={x} y="170">
                {label}
              </text>
            </g>
          ))}
          <text letterSpacing="5.2" x="470" y="168">
            {PI_IN_DIGITS}
          </text>
        </g>
      </svg>
    </div>
  );
}

function AgeCandle({ x, digit }: { x: number; digit: string }) {
  return (
    <g transform={`translate(${x} -98)`}>
      <path className="fill-season-accent" d="M0-46C7-38 6-30 0-30S-7-38 0-46Z" />
      <path className="stroke-muted-foreground" d="M0-31V-25" strokeWidth="1.5" />
      <text
        className="fill-season-scene font-sans font-extrabold"
        fontSize="36"
        stroke="#FFFFFF"
        strokeWidth="4"
        paintOrder="stroke"
        textAnchor="middle"
      >
        {digit}
      </text>
    </g>
  );
}

function BirthdayCake() {
  const age = new Date(useToday()).getFullYear() - GEWIS_FOUNDING_YEAR;
  return (
    <g transform="translate(176 150)">
      {[...String(age)].map((digit, index, digits) => (
        <AgeCandle digit={digit} key={index} x={(index - (digits.length - 1) / 2) * 27} />
      ))}
      <rect fill="#FBEBDD" height="44" rx="5" width="116" x="-58" y="-98" />
      <path
        className="fill-season-scene"
        d="M-58-90Q-58-98-50-98H50Q58-98 58-90V-82Q51-72 44-82 37-92 30-80 22-68 15-82 8-92 0-80-8-68-15-82-22-92-30-80-37-70-44-82-51-90-58-80Z"
      />
      <rect fill="#F7DFCB" height="48" rx="5" width="172" x="-86" y="-54" />
      <path
        className="fill-season-scene"
        d="M-86-46Q-86-54-78-54H78Q86-54 86-46V-38Q78-26 70-38 62-48 54-36 45-24 36-38 28-48 18-36 9-24 0-38-9-48-18-36-27-24-36-38-45-48-54-36-62-26-70-38-78-46-86-36Z"
      />
      <path d="M-80-16H80" stroke="#FFFFFF" strokeDasharray="1 9" strokeLinecap="round" strokeWidth="6" />
      <path d="M-102-6H102L92 0H-92Z" fill="#8894A3" />
    </g>
  );
}

function CrestFlag() {
  return (
    <g transform="translate(1150 22)">
      <path d="M0-6V128" stroke="#8894A3" strokeWidth="3" />
      <circle cy="-8" fill="#F2B632" r="4" />
      <path d="M0 0Q-18-7-36 0T-72 0V62Q-54 69-36 62T0 62Z" fill="#C8102E" />
      <path d={GEWIS_CREST_PATH} fill="#FFFFFF" transform="translate(-74 -6) scale(.5)" />
    </g>
  );
}

function BirthdayScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <svg
        className={LANDSCAPE_CLASS}
        viewBox="0 0 1200 172"
        xmlns="http://www.w3.org/2000/svg"
      >
        <BirthdayCake />
        {CAKE_PRESENTS.map((present) => (
          <Present key={`${present.x}${present.y}`} {...present} />
        ))}
        {PARTY_BALLOONS.map(({ x, y, color }) => (
          <g key={`${x}-${y}`}>
            <path
              className="stroke-muted-foreground"
              d={`M${x} ${y + 28}Q${x} 126 1016 148`}
              fill="none"
              strokeWidth="1.2"
            />
            <g transform={`translate(${x} ${y})`}>
              <path
                className={color}
                d="M0 24C-24 14-24-26 0-26S24 14 0 24L4 29H-4Z"
                stroke="#A9B4C1"
                strokeWidth="0.75"
              />
              <path d="M-10-12Q-9-19-3-20" fill="none" stroke="#FFFFFF" strokeLinecap="round" strokeOpacity="0.6" strokeWidth="3" />
            </g>
          </g>
        ))}
        <path d="M1006 138H1026L1030 150H1002Z" fill="#8894A3" />
        <CrestFlag />
        <path className="fill-season-scene-far" d="M0 150H1200V172H0Z" />
        <path
          className="stroke-season-scene"
          d={`M0 156${'q15 14 30 0'.repeat(40)}`}
          fill="none"
          strokeWidth="2.5"
        />
      </svg>
    </div>
  );
}

function PartyTent() {
  return (
    <g transform="translate(128 150)">
      <path d="M-92-58V0M92-58V0" stroke="#8894A3" strokeWidth="4" />
      <path d="M-100-58Q-30-74 0-116 30-74 100-58Z" fill="#DDE5EC" />
      <path
        className="fill-season-accent"
        d="M-100-58Q-30-74 0-116-22-74-50-58ZM0-58V-116Q10-78 50-58Z"
      />
      {TENT_STRIPES.map((x, index) => (
        <path
          className={index % 2 === 0 ? 'fill-season-accent' : 'fill-[#DDE5EC]'}
          d="M-25-58H25V-50Q12-36 0-50-12-36-25-50Z"
          key={x}
          transform={`translate(${x} 0)`}
        />
      ))}
      <path d="M0-116V-136" stroke="#8894A3" strokeWidth="2" />
      <path d="M0-136 24-129 0-122Z" fill="#F07D1A" />
      <path d="M-58-24H58V-18H-58Z" fill="#A0764F" />
      <path d="M-50-18V0M50-18V0" stroke="#A0764F" strokeWidth="4" />
      {[-38, -20, 16, 36].map((x) => (
        <g key={x} transform={`translate(${x} -24)`}>
          <path d="M5-10H9V-3H5" fill="none" stroke="#E0A21B" strokeWidth="1.8" />
          <path d="M-5-13H5V0H-5Z" fill="#F2B632" />
          <path d="M-6-16H6V-11H-6Z" fill="#FFFFFF" />
        </g>
      ))}
    </g>
  );
}

function IntroStudent({ x, height, shirt, hair, skin }: (typeof INTRO_STUDENTS)[number]) {
  return (
    <g transform={`translate(${x} 152)`}>
      <path d="M-5 0V-24M5 0V-24" stroke="#33415C" strokeWidth="7" />
      <path
        d={`M-10-22V${18 - height}Q-10 ${10 - height} 0 ${10 - height}T10 ${18 - height}V-22Z`}
        fill={shirt}
      />
      <path
        d={`M-9 ${18 - height}-17 ${2 - height}M9 ${18 - height} 17 ${2 - height}`}
        stroke={skin}
        strokeLinecap="round"
        strokeWidth="5"
      />
      <circle cy={1 - height} fill={skin} r="8.5" />
      <path
        d="M-9 1C-10-11 10-11 9 1 5-3-3-4-9 1Z"
        fill={hair}
        transform={`translate(0 ${-height})`}
      />
    </g>
  );
}

function GroupFlag() {
  return (
    <g transform="translate(410 28)">
      <path d="M0-4V124" stroke="#8894A3" strokeWidth="3" />
      <path d="M0 0Q-14-6-28 0T-56 0V34Q-42 40-28 34T0 34Z" fill="#F07D1A" />
      <path d="M-28 7-24.7 14.4-16.6 15.3-22.6 20.8-21 28.7-28 24.7-35 28.7-33.4 20.8-39.4 15.3-31.3 14.4Z" fill="#FFFFFF" />
    </g>
  );
}

function AtlasBuilding() {
  return (
    <g transform="translate(1036 150)">
      <path d="M-118-112H118V-10H-118Z" fill="#4B6478" />
      <path d="M-118-112H118V-106H-118Z" fill="#33485A" />
      {ATLAS_FLOORS.map((floor) => (
        <path
          className="stroke-season-glow"
          d={`M-108 ${-97 + floor * 13}H108`}
          key={floor}
          strokeDasharray={floor % 2 === 0 ? '14 4 14 22' : '14 22 14 4'}
          strokeDashoffset={floor * 18}
          strokeWidth="7"
        />
      ))}
      <path d="M-104-10V0M-64-10V0M-24-10V0M24-10V0M64-10V0M104-10V0" stroke="#33485A" strokeWidth="5" />
      <path d="M-18-14H18V0H-18Z" fill="#33485A" />
    </g>
  );
}

function IntroScene({ className }: DecorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Drift />
      <svg
        className={LANDSCAPE_CLASS}
        viewBox="0 0 1200 170"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path className="fill-season-scene-far" d="M0 170V138Q300 126 600 140T1200 134V170Z" />
        <AtlasBuilding />
        <PartyTent />
        <GroupFlag />
        {INTRO_STUDENTS.map((student) => (
          <IntroStudent key={student.x} {...student} />
        ))}
        <Bicycle color="#2B62B8" x={800} />
        <Bicycle color="#C8443C" x={868} />
        <path className="fill-season-scene" d={`M0 170V152${GRASS.repeat(40)}V170Z`} />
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

function GrassBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={GRASS_BANK_PATH} />;
}

function GrassCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={GRASS_CAP_PATH} />;
}

function RabbitEars({ className }: DecorProps) {
  return (
    <g className={className}>
      <g fill="#C9AE94">
        <path d={RABBIT_EAR_PATH} transform="translate(8 2) rotate(-10) scale(.5)" />
        <path d={RABBIT_EAR_PATH} transform="translate(17 2) rotate(14) scale(.5)" />
      </g>
      <g fill="#F2B5C0">
        <path d={RABBIT_INNER_EAR_PATH} transform="translate(8 2) rotate(-10) scale(.5)" />
        <path d={RABBIT_INNER_EAR_PATH} transform="translate(17 2) rotate(14) scale(.5)" />
      </g>
    </g>
  );
}

function CrownBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={CROWN_BANK_PATH} />;
}

function CrownCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={CROWN_CAP_PATH} />;
}

function OrangeCrown({ className }: DecorProps) {
  return (
    <g className={className}>
      <path d="M2 1-1-11 7-5 14-15 21-5 29-11 26 1Z" fill="#F57C00" />
      <g fill="#FFC83D">
        <circle cx="-1" cy="-11" r="1.8" />
        <circle cx="14" cy="-15" r="1.8" />
        <circle cx="29" cy="-11" r="1.8" />
      </g>
      <path d="M1.4-3H26.6V-1.4H1.4Z" fill="#C8102E" />
      <path d="M1.4-1.4H26.6V.2H1.4Z" fill="#FFFFFF" />
      <path d="M1.4 .2H26.6V1.8H1.4Z" fill="#1E4F9C" />
    </g>
  );
}

function RoofBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={ROOF_BANK_PATH} />;
}

function RoofCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={ROOF_CAP_PATH} />;
}

function Mitre({ className }: DecorProps) {
  return (
    <g className={className}>
      <path d="M3 1 1-7C2-13 9-17 14-21 19-17 26-13 27-7L25 1Z" fill="#C8102E" />
      <path d="M14-17V-2M8.5-9.5H19.5" fill="none" stroke="#FFC83D" strokeWidth="2.4" />
      <path d="M2.6-2H25.4L25 2H3Z" fill="#FFC83D" />
    </g>
  );
}

function FlagBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={FLAG_BANK_PATH} />;
}

function FlagCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={FLAG_CAP_PATH} />;
}

function FoamFlag({ className }: DecorProps) {
  return (
    <g className={className}>
      <path d="M6 3V-20" stroke="#8894A3" strokeLinecap="round" strokeWidth="1.4" />
      <circle cx="6" cy="-20.5" fill="#F2B632" r="1.5" />
      <g transform="translate(6.6 -18.5) scale(.28)">
        <DutchFlag />
      </g>
    </g>
  );
}

function RulerEdge({ className }: DecorProps) {
  return <EdgeLine className={className} path={RULER_PATH} />;
}

function GraduationCap({ className }: DecorProps) {
  return (
    <g className={className}>
      <path d="M4-5V2Q14 7 24 2V-5Z" fill="#2E3D5C" />
      <path d="M14-15 34-7.5 14 0-6-7.5Z" fill="#40547D" />
      <path d="M14-7.5 29-5V2" fill="none" stroke="#FFC83D" strokeLinecap="round" strokeWidth="1.4" />
      <path d="M27.6 1.5H30.4L31 6H27Z" fill="#FFC83D" />
    </g>
  );
}

function CloudBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={CLOUD_BANK_PATH} />;
}

function CloudCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={CLOUD_CAP_PATH} />;
}

function DaisyCrown({ className }: DecorProps) {
  return (
    <g className={className}>
      <path d="M1 1Q14-5 27 1" fill="none" stroke="#5E9A4B" strokeWidth="2" />
      <Daisy scale={0.62} x={1.5} y={0.5} />
      <Daisy scale={0.72} x={8} y={-2} />
      <Daisy scale={0.85} x={15} y={-2.8} />
      <Daisy scale={0.72} x={21.5} y={-1.6} />
      <Daisy scale={0.62} x={27} y={0.8} />
    </g>
  );
}

function BareHead() {
  return null;
}

function BatwingBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={BATWING_BANK_PATH} />;
}

function BatwingCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={BATWING_CAP_PATH} />;
}

function WitchHat({ className }: DecorProps) {
  return (
    <g className={className}>
      <ellipse cx="14" cy="0" fill="#4A2D73" rx="18" ry="3.2" />
      <path d="M5-1C8-7 9-12 12-16 15-19 20-18 22-15 19-15 18-14 18.5-11 19-7 21-4 23-1Q14 1.5 5-1Z" fill="#6A45A0" />
      <path d="M6.5-4Q14-1.5 21.3-4L23-1Q14 1.5 5-1Z" fill="#F08A24" />
      <rect fill="none" height="3.2" rx="0.5" stroke="#FFD84D" strokeWidth="1" width="4" x="12" y="-3.6" />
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

function FoamBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={FOAM_BANK_PATH} />;
}

function FoamCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={FOAM_CAP_PATH} />;
}

function TopHat({ className }: DecorProps) {
  return (
    <g className={className}>
      <path d="M6 0 4.5-18Q14-20.5 23.5-18L22 0Z" fill="#46528A" />
      <path d="M5.6-6Q14-4 22.4-6L22-1H6Z" fill="#F2B632" />
      <ellipse cx="14" fill="#38427A" rx="17" ry="2.8" />
    </g>
  );
}

function PiBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={PI_BANK_PATH} />;
}

function PiCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={PI_CAP_PATH} />;
}

function PieHat({ className }: DecorProps) {
  return (
    <g className={className}>
      <path d="M0-4C4-19 24-19 28-4Z" fill="#C98A47" />
      <path
        d={PI_PATH}
        fill="none"
        stroke="#FFF1D6"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.8"
        transform="translate(14 -9.5) scale(.52)"
      />
      <path d="M-1-3.5H29L25 2H3Z" fill="#8FA3BD" />
      <rect fill="#E0AC6B" height="3" rx="1.5" width="32" x="-2" y="-5" />
    </g>
  );
}

function CandleBank({ className }: DecorProps) {
  return <EdgeLine className={className} path={CANDLE_BANK_PATH} />;
}

function CandleCap({ className }: DecorProps) {
  return <EdgeLine className={className} path={CANDLE_CAP_PATH} />;
}

function PartyHat({ className }: DecorProps) {
  return (
    <g className={className}>
      <path d="M4 0 14-20 24 0Q14 3 4 0Z" fill="#C8102E" />
      <path d="M11-14 17.8-12.4 19.6-8.8 8.6-9.2ZM6.4-4.8 21.8-4.4 23.4-1.2 4.6-1.2Z" fill="#FFFFFF" />
      <circle cx="14" cy="-20" fill="#F2B632" r="2.8" />
    </g>
  );
}

function PropellerCap({ className }: DecorProps) {
  return (
    <g className={className}>
      <path d="M3 1C3-15 25-15 25 1Z" fill="#1F9E8F" />
      <path d="M9 1C9-9 12-11 14-11S19-9 19 1Z" fill="#F07D1A" />
      <path d="M2-1Q-7 0-8 3 2 4 12 1.5Z" fill="#17786D" />
      <path d="M14-11V-15" stroke="#5B6676" strokeWidth="1.6" />
      <path d="M14-15.5C8-19.5 4-18 3-15.5 7-13.5 11-13.5 14-15.5Z" fill="#C8443C" />
      <path d="M14-15.5C20-19.5 24-18 25-15.5 21-13.5 17-13.5 14-15.5Z" fill="#2B62B8" />
    </g>
  );
}

const SEASON_DECOR = {
  newyear: {
    weather: Drift,
    scene: NewYearScene,
    bank: FoamBank,
    cap: FoamCap,
    hat: TopHat,
  },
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
  piday: {
    weather: Drift,
    scene: PiScene,
    bank: PiBank,
    cap: PiCap,
    hat: PieHat,
  },
  goodfriday: {
    weather: Drift,
    scene: CalvaryScene,
    bank: SnowBank,
    cap: SnowCap,
    hat: BareHead,
  },
  easter: {
    weather: Drift,
    scene: SpringScene,
    bank: GrassBank,
    cap: GrassCap,
    hat: RabbitEars,
  },
  kingsday: {
    weather: Drift,
    scene: CanalScene,
    bank: CrownBank,
    cap: CrownCap,
    hat: OrangeCrown,
  },
  liberationday: {
    weather: Drift,
    scene: LiberationScene,
    bank: FlagBank,
    cap: FlagCap,
    hat: FoamFlag,
  },
  ascension: {
    weather: Drift,
    scene: DawnScene,
    bank: CloudBank,
    cap: CloudCap,
    hat: DaisyCrown,
  },
  gewisbirthday: {
    weather: Drift,
    scene: BirthdayScene,
    bank: CandleBank,
    cap: CandleCap,
    hat: PartyHat,
  },
  introweek: {
    weather: Drift,
    scene: IntroScene,
    bank: GrassBank,
    cap: GrassCap,
    hat: PropellerCap,
  },
  halloween: {
    weather: Drift,
    scene: HauntedScene,
    bank: BatwingBank,
    cap: BatwingCap,
    hat: WitchHat,
  },
  sinterklaas: {
    weather: Drift,
    scene: SteamboatScene,
    bank: RoofBank,
    cap: RoofCap,
    hat: Mitre,
  },
  exams: {
    weather: Drift,
    scene: StudyScene,
    bank: RulerEdge,
    cap: RulerEdge,
    hat: GraduationCap,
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
