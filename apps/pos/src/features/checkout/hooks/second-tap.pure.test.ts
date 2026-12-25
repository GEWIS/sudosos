import { expect, it } from 'vitest';
import { isMeantForClosedScreen, isSecondTap } from './second-tap.pure';

const first = { timeStamp: 1_000, clientX: 460, clientY: 169 };

it.each([
  ['the same place at once', { timeStamp: 1_120, clientX: 463, clientY: 171 }, true],
  ['the same place after half a second', { timeStamp: 1_501, clientX: 460, clientY: 169 }, false],
  ['another product at once', { timeStamp: 1_120, clientX: 620, clientY: 169 }, false],
  ['another row of products at once', { timeStamp: 1_120, clientX: 460, clientY: 400 }, false],
])('a tap on %s', (_where, second, expected) => {
  expect(isSecondTap(first, second)).toBe(expected);
});

it.each([
  ['no screen closed', null, false],
  ['the screen closed while the finger came down', 1_010, true],
  ['the screen closed just before', 501, true],
  ['the screen closed over half a second before', 499, false],
])('a tap when %s', (_when, closedAt, expected) => {
  expect(isMeantForClosedScreen(closedAt, first)).toBe(expected);
});
