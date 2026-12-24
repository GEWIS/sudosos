// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

const palette = new Map(
  [...css.matchAll(/(--wrapped-\w+): (#[0-9a-f]{6});/g)].map((match) => [match[1]!, match[2]!]),
);

const tones = [...css.matchAll(/\.wrapped-tone-(\w+) \{([^}]+)\}/g)].map((match) => {
  const colors = new Map(
    [...match[2]!.matchAll(/--wrapped-([\w-]+): var\((--wrapped-\w+)\);/g)].map((entry) => [
      entry[1]!,
      palette.get(entry[2]!)!,
    ]),
  );
  return { name: match[1]!, color: (role: string) => colors.get(role)! };
});

function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5]
    .map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

function contrast(first: string, second: string): number {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light! + 0.05) / (dark! + 0.05);
}

describe('Wrapped tones', () => {
  it('covers all eight tones', () => {
    expect(tones.map((tone) => tone.name)).toEqual(['plum', 'foam', 'tomato', 'amber', 'bottle', 'cobalt', 'pink', 'mint']);
  });

  it.each(tones)('keeps text and large figures readable in $name', ({ color }) => {
    expect(contrast(color('surface'), color('ink'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('pop'), color('pop-ink'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('surface'), color('pop'))).toBeGreaterThanOrEqual(3);
  });
});
