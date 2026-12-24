const SECOND_TAP_MS = 500;
const SECOND_TAP_PX = 40;

export type Tap = Pick<MouseEvent, 'timeStamp' | 'clientX' | 'clientY'>;

export function isSecondTap(first: Tap, second: Tap): boolean {
  return (
    second.timeStamp - first.timeStamp <= SECOND_TAP_MS &&
    Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY) <= SECOND_TAP_PX
  );
}
