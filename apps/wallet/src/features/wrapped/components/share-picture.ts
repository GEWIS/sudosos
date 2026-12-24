import { ARCHETYPE_ART, CAP_SIZE, capShapes, paintVariable, type ArtShape, type WrappedPaint } from './wrapped-art';
import type { Archetype } from '../hooks/wrapped.pure';
import type { ShareLine } from '../hooks/useShareLines';

export const PICTURE_WIDTH = 1080;
export const PICTURE_HEIGHT = 1920;

const MARGIN = 84;
const CONTENT_WIDTH = PICTURE_WIDTH - 2 * MARGIN;
const DISPLAY_FONT = '"Londrina Solid"';
const TEXT_FONT = 'system-ui, sans-serif';
const LINE_HEIGHT = 116;
const CAP_TOP = 505;
const CAP_MAX_SIZE = 880;
const VALUE_SIZE = 80;
const SMALLEST_SINGLE_LINE_VALUE = 52;
const LINES_BOTTOM = PICTURE_HEIGHT - 190;

export interface SharePictureContent {
  firstName: string;
  year: number;
  archetype: Archetype;
  archetypeName: string;
  lines: readonly ShareLine[];
  signature: string;
}

function displayFont(size: number): string {
  return `900 ${size}px ${DISPLAY_FONT}, ${TEXT_FONT}`;
}

function fitDisplayFont(context: CanvasRenderingContext2D, text: string, maxSize: number, maxWidth: number) {
  context.font = displayFont(maxSize);
  const width = context.measureText(text).width;
  if (width > maxWidth) context.font = displayFont(Math.floor((maxSize * maxWidth) / width));
}

function splitInHalf(text: string): [string, string] | null {
  const spaces = [...text.matchAll(/ /g)].map((match) => match.index);
  if (spaces.length === 0) return null;
  const middle = text.length / 2;
  const split = spaces.reduce((best, index) => (Math.abs(index - middle) < Math.abs(best - middle) ? index : best));
  return [text.slice(0, split), text.slice(split + 1)];
}

function drawValue(context: CanvasRenderingContext2D, value: string, top: number, maxWidth: number) {
  const right = PICTURE_WIDTH - MARGIN;
  context.textAlign = 'right';
  context.font = displayFont(VALUE_SIZE);
  const singleLineSize = (VALUE_SIZE * maxWidth) / context.measureText(value).width;
  const halves = singleLineSize < SMALLEST_SINGLE_LINE_VALUE ? splitInHalf(value) : null;
  if (!halves) {
    fitDisplayFont(context, value, VALUE_SIZE, maxWidth);
    context.fillText(value, right, top + 88);
    return;
  }
  const longest = halves[0].length > halves[1].length ? halves[0] : halves[1];
  fitDisplayFont(context, longest, 50, maxWidth);
  context.fillText(halves[0], right, top + 54);
  context.fillText(halves[1], right, top + 102);
}

function drawArt(
  context: CanvasRenderingContext2D,
  shapes: readonly ArtShape[],
  color: (paint: WrappedPaint) => string,
) {
  for (const { d, paint, strokeWidth } of shapes) {
    const path = new Path2D(d);
    if (strokeWidth) {
      context.lineWidth = strokeWidth;
      context.lineCap = 'round';
      context.strokeStyle = color(paint);
      context.stroke(path);
    } else {
      context.fillStyle = color(paint);
      context.fill(path);
    }
  }
}

export async function paintSharePicture(canvas: HTMLCanvasElement, content: SharePictureContent): Promise<void> {
  await document.fonts.load(displayFont(100));
  const context = canvas.getContext('2d');
  if (!context) return;
  const styles = getComputedStyle(canvas);
  const color = (paint: WrappedPaint) => styles.getPropertyValue(paintVariable(paint)).trim();

  context.fillStyle = color('surface');
  context.fillRect(0, 0, PICTURE_WIDTH, PICTURE_HEIGHT);

  context.fillStyle = color('ink');
  context.textBaseline = 'alphabetic';
  context.textAlign = 'left';
  fitDisplayFont(context, content.firstName, 130, CONTENT_WIDTH);
  context.fillText(content.firstName, MARGIN, 190);
  fitDisplayFont(context, String(content.year), 400, CONTENT_WIDTH);
  context.fillText(String(content.year), MARGIN - 8, 500);

  const art = ARCHETYPE_ART[content.archetype];
  const linesTop = LINES_BOTTOM - content.lines.length * LINE_HEIGHT;
  const nameBaseline = linesTop - 50;
  const capSize = Math.min(CAP_MAX_SIZE, nameBaseline - 150 - CAP_TOP);

  context.save();
  context.translate(PICTURE_WIDTH - MARGIN - capSize / 2 + 20, CAP_TOP + capSize / 2);
  context.rotate((-8 * Math.PI) / 180);
  context.scale(capSize / CAP_SIZE, capSize / CAP_SIZE);
  context.translate(-CAP_SIZE / 2, -CAP_SIZE / 2);
  drawArt(context, [...capShapes(art.tone), ...art.shapes], color);
  context.restore();

  context.fillStyle = color('pop');
  fitDisplayFont(context, content.archetypeName, 190, CONTENT_WIDTH);
  context.fillText(content.archetypeName, MARGIN, nameBaseline);

  context.fillStyle = color('ink');
  content.lines.forEach((line, index) => {
    const top = linesTop + index * LINE_HEIGHT;
    context.fillRect(MARGIN, top, CONTENT_WIDTH, 7);
    context.textAlign = 'left';
    context.font = `600 44px ${TEXT_FONT}`;
    const labelWidth = context.measureText(line.label).width;
    context.fillText(line.label, MARGIN, top + 78);
    drawValue(context, line.value, top, CONTENT_WIDTH - labelWidth - 48);
  });

  context.textAlign = 'left';
  context.font = displayFont(64);
  context.fillText(content.signature, MARGIN, PICTURE_HEIGHT - 90);
}
