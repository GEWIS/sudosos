export type Archetype =
  | 'monsterSjaars'
  | 'bartender'
  | 'driver'
  | 'explorer'
  | 'regular'
  | 'daytimer'
  | 'purist'
  | 'allRounder';

export type WrappedColor = 'tomato' | 'amber' | 'bottle' | 'cobalt' | 'pink' | 'mint' | 'plum' | 'foam';
export type WrappedPaint = WrappedColor | 'surface' | 'ink' | 'pop' | 'pop-ink';

export interface ArtShape {
  d: string;
  paint: WrappedPaint;
  strokeWidth?: number;
}

export interface CapArt {
  tone: WrappedColor;
  shapes: readonly ArtShape[];
}

export const CAP_SIZE = 100;
const CAP_CENTER = CAP_SIZE / 2;
const CAP_TEETH = 21;
const CAP_POINTS_PER_TOOTH = 10;

export const TONE_CLASSES: Record<WrappedColor, string> = {
  tomato: 'wrapped-tone-tomato',
  amber: 'wrapped-tone-amber',
  bottle: 'wrapped-tone-bottle',
  cobalt: 'wrapped-tone-cobalt',
  pink: 'wrapped-tone-pink',
  mint: 'wrapped-tone-mint',
  plum: 'wrapped-tone-plum',
  foam: 'wrapped-tone-foam',
};

export function paintVariable(paint: WrappedPaint): string {
  return `--wrapped-${paint}`;
}

function circle(x: number, y: number, radius: number): string {
  return `M${x - radius} ${y}a${radius} ${radius} 0 1 0 ${radius * 2} 0a${radius} ${radius} 0 1 0 ${-radius * 2} 0Z`;
}

function pointAt(radius: number, turn: number): string {
  const angle = (turn - 0.25) * 2 * Math.PI;
  return `${(CAP_CENTER + radius * Math.cos(angle)).toFixed(2)} ${(CAP_CENTER + radius * Math.sin(angle)).toFixed(2)}`;
}

function slice(from: number, to: number, radius: number): string {
  return `M${CAP_CENTER} ${CAP_CENTER}L${pointAt(radius, from)}A${radius} ${radius} 0 0 1 ${pointAt(radius, to)}Z`;
}

function capEdge(): string {
  const points = Array.from({ length: CAP_TEETH * CAP_POINTS_PER_TOOTH }, (_, index) => {
    const turn = index / (CAP_TEETH * CAP_POINTS_PER_TOOTH);
    return pointAt(47.2 + 2.3 * Math.cos(turn * CAP_TEETH * 2 * Math.PI), turn);
  });
  return `M${points.join('L')}Z`;
}

const CAP_EDGE = capEdge();
const CAP_FACE: ArtShape = { d: circle(CAP_CENTER, CAP_CENTER, 39.5), paint: 'surface' };

export function capShapes(tone: WrappedColor): readonly ArtShape[] {
  return [{ d: CAP_EDGE, paint: tone === 'tomato' ? 'ink' : 'pop' }, CAP_FACE];
}

const SUN_RAYS = Array.from({ length: 8 }, (_, index) => `M${pointAt(21, index / 8)}L${pointAt(30, index / 8)}`).join('');
const WHEEL_COLORS: readonly WrappedColor[] = ['tomato', 'amber', 'cobalt', 'foam', 'pink', 'bottle'];

export const GLASS_ART: CapArt = {
  tone: 'bottle',
  shapes: [
    { d: 'M34 34H66L62 75H38Z', paint: 'amber' },
    { d: 'M44 45L45 66M56 45L55 66', paint: 'plum', strokeWidth: 3.5 },
    {
      d: 'M35 41A7.5 7.5 0 0 1 31 27.5A8 8 0 0 1 42 22A10 10 0 0 1 59 22.5A8 8 0 0 1 69 30A6.5 6.5 0 0 1 65 41A5 5 0 0 1 56 40A6 6 0 0 1 45 40A5.5 5.5 0 0 1 35 41Z',
      paint: 'foam',
    },
  ],
};

export const LOCK_ART: CapArt = {
  tone: 'pink',
  shapes: [
    { d: 'M38 48V38A12 12 0 0 1 62 38V48', paint: 'ink', strokeWidth: 7 },
    { d: 'M29 46H71V76H29Z', paint: 'ink' },
    { d: 'M50 57V66', paint: 'surface', strokeWidth: 6 },
  ],
};

export const PAUSED_ART: CapArt = {
  tone: 'amber',
  shapes: [{ d: 'M39 33V67M61 33V67', paint: 'ink', strokeWidth: 12 }],
};

export const SWITCHED_OFF_ART: CapArt = {
  tone: 'cobalt',
  shapes: [
    { d: 'M50 26V48', paint: 'pop', strokeWidth: 8 },
    { d: 'M36 35A23 23 0 1 0 64 35', paint: 'ink', strokeWidth: 8 },
  ],
};

export const ALERT_ART: CapArt = {
  tone: 'amber',
  shapes: [
    { d: 'M50 27V54', paint: 'ink', strokeWidth: 11 },
    { d: circle(50, 71, 6), paint: 'ink' },
  ],
};

export const EMPTY_GLASS_ART: CapArt = {
  tone: 'plum',
  shapes: [
    { d: 'M34 27L39 75H61L66 27', paint: 'ink', strokeWidth: 5 },
    { d: 'M40 68H60L59.5 72H40.5Z', paint: 'amber' },
  ],
};

export const ARCHETYPE_ART: Record<Archetype, CapArt> = {
  monsterSjaars: {
    tone: 'mint',
    shapes: [
      { d: 'M39 20H61L66 28V72L61 80H39L34 72V28Z', paint: 'ink' },
      { d: 'M34 30H66M34 70H66', paint: 'surface', strokeWidth: 2 },
      { d: 'M55 34L40 53H49L45 67L61 47H52Z', paint: 'amber' },
    ],
  },
  bartender: {
    tone: 'tomato',
    shapes: [
      { d: 'M36 17H46L44 32H38Z', paint: 'pop' },
      { d: 'M27 78V37A6 6 0 0 1 33 31H60A8 8 0 0 1 68 39V47H58V42H38V78Z', paint: 'ink' },
      { d: 'M50 54H76L73 78H53Z', paint: 'amber' },
      { d: 'M49 51H77V59H49Z', paint: 'foam' },
    ],
  },
  driver: {
    tone: 'cobalt',
    shapes: [
      { d: 'M24 47H76M50 50V76', paint: 'ink', strokeWidth: 8 },
      { d: circle(50, 50, 27), paint: 'ink', strokeWidth: 8 },
      { d: circle(50, 49, 9.5), paint: 'pop' },
    ],
  },
  explorer: {
    tone: 'pink',
    shapes: [
      { d: circle(50, 50, 28), paint: 'ink', strokeWidth: 5 },
      { d: 'M50 24V30M50 70V76M24 50H30M70 50H76', paint: 'ink', strokeWidth: 4 },
      { d: 'M66 34L57 57L43 43Z', paint: 'tomato' },
      { d: 'M34 66L43 43L57 57Z', paint: 'ink' },
      { d: circle(50, 50, 3.5), paint: 'surface' },
    ],
  },
  regular: {
    tone: 'plum',
    shapes: [
      { d: 'M33 30V70M44 30V70M55 30V70M66 30V70', paint: 'ink', strokeWidth: 6.5 },
      { d: 'M23 63L77 37', paint: 'pop', strokeWidth: 6.5 },
    ],
  },
  daytimer: {
    tone: 'amber',
    shapes: [
      { d: SUN_RAYS, paint: 'ink', strokeWidth: 6 },
      { d: circle(50, 50, 15), paint: 'tomato' },
    ],
  },
  purist: GLASS_ART,
  allRounder: {
    tone: 'mint',
    shapes: [
      { d: circle(50, 50, 30), paint: 'ink' },
      ...WHEEL_COLORS.map((paint, index): ArtShape => ({
        d: slice(index / WHEEL_COLORS.length, (index + 1) / WHEEL_COLORS.length, 27),
        paint,
      })),
      { d: circle(50, 50, 6), paint: 'ink' },
    ],
  },
};
