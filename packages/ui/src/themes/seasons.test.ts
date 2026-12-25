// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SEASONS } from './season';
import { GEWIS_THEMES } from './theme';

function blockTokens(css: string, selector: string): [string, string][] {
  const blocks = css.split(`\n${selector} {`).slice(1).map((rest) => rest.slice(0, rest.indexOf('}')));
  if (blocks.length === 0) throw new Error(`No block for ${selector}`);
  return blocks.flatMap((block) =>
    [...block.matchAll(/(--[\w-]+): (#[0-9a-f]{6});/g)].map((match): [string, string] => [match[1]!, match[2]!]),
  );
}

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

describe.each(SEASONS)('%s surfaces', (season) => {
  const tokens = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
  const seasons = readFileSync(new URL('./seasons.css', import.meta.url), 'utf8');

  it.each(GEWIS_THEMES.flatMap((theme) => [{ theme, dark: false }, { theme, dark: true }]))(
    'keep text readable in $theme (dark: $dark)',
    ({ theme, dark }) => {
      const colors = new Map([
        ...blockTokens(tokens, ':root'),
        ...(dark ? blockTokens(tokens, '.dark') : []),
        ...blockTokens(tokens, `[data-theme="${theme}"]`),
        ...(dark ? blockTokens(tokens, `.dark [data-theme="${theme}"]`) : []),
        ...blockTokens(seasons, `:root[data-season='${season}']`),
        ...(dark ? blockTokens(seasons, `:root.dark[data-season='${season}']`) : []),
      ]);
      const driftColors = [...colors.keys()].filter((name) => name.startsWith('--season-drift'));
      for (const surface of ['--surface-background', '--surface-card', '--surface-muted', ...driftColors]) {
        for (const text of ['--surface-foreground', '--surface-muted-foreground']) {
          expect(contrast(colors.get(surface)!, colors.get(text)!)).toBeGreaterThanOrEqual(4.5);
        }
      }
      for (const surface of ['background', 'card']) {
        expect(
          contrast(colors.get(`--surface-${surface}`)!, colors.get('--brand-accent-text')!),
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
