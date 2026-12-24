const STROKES_PER_GROUP = 5;
const GROUP_WIDTH = 16;
const GROUP_HEIGHT = 17;
const STROKE_GAP = 3.2;
const STROKE_TOP = 2;
const STROKE_BOTTOM = 13;
const WIDTH_TO_HEIGHT = 1.15;

export interface TallyLayout {
  width: number;
  height: number;
  uprights: string;
  slashes: string;
}

export function layoutTally(count: number): TallyLayout {
  const groups = Math.ceil(count / STROKES_PER_GROUP);
  const columns = Math.max(3, Math.ceil(Math.sqrt(groups * WIDTH_TO_HEIGHT * (GROUP_HEIGHT / GROUP_WIDTH))));
  let uprights = '';
  let slashes = '';
  for (let stroke = 0; stroke < count; stroke += 1) {
    const group = Math.floor(stroke / STROKES_PER_GROUP);
    const position = stroke % STROKES_PER_GROUP;
    const left = (group % columns) * GROUP_WIDTH + 2;
    const top = Math.floor(group / columns) * GROUP_HEIGHT;
    if (position === STROKES_PER_GROUP - 1) {
      slashes += `M${left - 1} ${top + STROKE_BOTTOM - 1.5}L${left + 10.6} ${top + STROKE_TOP + 1.5}`;
    } else {
      const x = (left + position * STROKE_GAP).toFixed(1);
      uprights += `M${x} ${top + STROKE_TOP}V${top + STROKE_BOTTOM}`;
    }
  }
  return { width: columns * GROUP_WIDTH, height: Math.max(1, Math.ceil(groups / columns)) * GROUP_HEIGHT, uprights, slashes };
}
