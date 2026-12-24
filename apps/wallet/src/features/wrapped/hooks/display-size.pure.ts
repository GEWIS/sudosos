const CARD_WIDTH_PERCENT = 84;
const CHARACTER_WIDTH_RATIO = 0.5;
const FULL_SIZE_CHARACTERS = 20;

export function displayFontSize(text: string, maxHeightPercent: number, maxWidthPercent = CARD_WIDTH_PERCENT): string {
  const longestWord = Math.max(1, ...text.split(' ').map((word) => word.length));
  const widthPercent = maxWidthPercent / (longestWord * CHARACTER_WIDTH_RATIO);
  const heightPercent = maxHeightPercent * Math.min(1, Math.sqrt(FULL_SIZE_CHARACTERS / Math.max(1, text.length)));
  return `min(${heightPercent.toFixed(1)}cqb, ${widthPercent.toFixed(1)}cqi)`;
}
