/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */

/**
 * @module helpers
 */

/**
 * Everything that decides the order of `GET /users/search`: the name score plus the activity bonus.
 */
export const USER_SEARCH_WEIGHTS = {
  /** Score of one typed word. The name score is the average over the typed words. */
  match: {
    exact: 100,
    prefix: 75,
    substring: 50,
    oneTypo: 25,
    twoTypos: 20,
  },
  /**
   * Added when the typed text is the complete name or includes an exact member number, so
   * "Jan Berg" beats "Jan van den Berg" and member 1234 beats regular 12345. Higher than the
   * activity bonus, because an exact full match leaves no doubt about who is meant.
   */
  fullNameBonus: 45,
  activity: {
    /**
     * Highest bonus for buying recently and often. For one typed word, a regular can make up one
     * step in match quality, such as exact over prefix, but not two.
     */
    maxBonus: 40,
    /** Purchases before this many days ago are ignored. */
    windowDays: 90,
    recency: 0.5,
    /** Days after which the recency score is halved. */
    recencyHalfLifeDays: 14,
    frequency: 0.5,
    /** Number of purchases that gives half of the frequency score. */
    frequencyHalfPoint: 10,
  },
} as const;

/** Shorter words need to match without typos, because almost any short word is one edit away. */
const MIN_LENGTH_ONE_TYPO = 4;
/** From this length, the word may also be the unfinished start of a name with a typo in it. */
const MIN_LENGTH_PREFIX_TYPO = 5;
const MIN_LENGTH_TWO_TYPOS = 8;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Letters that Unicode does not decompose into a base letter and an accent. */
const SPECIAL_LETTERS: Record<string, string> = {
  ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i',
};

export interface SearchableUser {
  firstName: string;
  lastName?: string | null;
  nickname?: string | null;
  memberId?: number;
}

/** The purchases of one user within the activity window. */
export interface PurchaseActivity {
  count: number;
  latest: Date;
}

/**
 * Splits text into lower case words without accents. Apostrophes are dropped (`O'Brien` is one
 * word) and every other symbol separates words (`Anne-Marie` is two).
 */
export function toSearchWords(text: string): string[] {
  const words = text
    // Before the decomposition, which turns a loose acute accent into a space.
    .replace(/['’‘ʼ`´]/g, '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[ßæœøłđðþı]/g, (letter) => SPECIAL_LETTERS[letter])
    .split(/[^\p{L}\p{N}]+/u);
  return words.filter((word) => word.length > 0);
}

/**
 * Counts the inserted, missing, wrong and swapped neighbouring letters between a typed word and a name.
 * @param word - The typed word.
 * @param name - The name to compare with.
 * @param allowUnfinished - Compare with the closest start of the name instead of all of it.
 */
function countTypos(word: string, name: string, allowUnfinished: boolean): number {
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: name.length + 1 }, (_, j) => j);
  for (let i = 1; i <= word.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= name.length; j += 1) {
      const substitution = previous[j - 1] + (word[i - 1] === name[j - 1] ? 0 : 1);
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution);
      if (i > 1 && j > 1 && word[i - 1] === name[j - 2] && word[i - 2] === name[j - 1]) {
        current[j] = Math.min(current[j], beforePrevious[j - 2] + 1);
      }
    }
    beforePrevious = previous;
    previous = current;
  }
  return allowUnfinished ? Math.min(...previous) : previous[name.length];
}

function maxTypos(word: string): number {
  // A number with a typo is another member number.
  if (word.length < MIN_LENGTH_ONE_TYPO || /\p{N}/u.test(word)) return 0;
  return word.length < MIN_LENGTH_TWO_TYPOS ? 1 : 2;
}

function scoreTypos(word: string, names: string[]): number {
  const { oneTypo, twoTypos } = USER_SEARCH_WEIGHTS.match;
  const allowed = maxTypos(word);
  if (allowed === 0) return 0;

  const allowUnfinished = word.length >= MIN_LENGTH_PREFIX_TYPO;
  const typos = names
    .filter((name) => name.length >= word.length - allowed
      && (allowUnfinished || name.length <= word.length + allowed))
    // An unfinished word cannot reach further into the name than this.
    .map((name) => countTypos(word, name.slice(0, word.length + allowed + 1), allowUnfinished));
  const fewest = Math.min(...typos);
  if (fewest > allowed) return 0;
  return fewest <= 1 ? oneTypo : twoTypos;
}

/** Scores a typed word against the member number, which can be typed with the `m` of a GEWIS account. */
function scoreMemberId(word: string, memberId: number | undefined): number {
  const digits = /^m?(\d+)$/.exec(word)?.[1];
  if (memberId === undefined || digits === undefined) return 0;
  if (memberId.toString() === digits) return USER_SEARCH_WEIGHTS.match.exact;
  return memberId.toString().startsWith(digits) ? USER_SEARCH_WEIGHTS.match.prefix : 0;
}

function scoreWord(word: string, names: string[], memberScore: number): number {
  const { exact, prefix, substring } = USER_SEARCH_WEIGHTS.match;
  if (memberScore === exact || names.includes(word)) return exact;
  if (memberScore === prefix || names.some((name) => name.startsWith(word))) return prefix;
  if (names.some((name) => name.includes(word))) return substring;
  return scoreTypos(word, names);
}

/**
 * Scores how well the typed words match the names and member number of a user.
 * @param words - The typed words, from {@link toSearchWords}.
 * @param user - The user to score.
 * @returns 0 when one of the words matches nothing, or when there are no words.
 */
export function scoreNameMatch(words: string[], user: SearchableUser): number {
  if (words.length === 0) return 0;

  const [first, nickname, last] = [user.firstName, user.nickname, user.lastName]
    .map((name) => toSearchWords(name ?? ''));

  // Compared without spaces, so "janberg" finds "Jan Berg". Only a complete first and last name
  // counts: parts would make "anna" match "Johan Naber", and a single-word account without a last
  // name must not outrank regulars who share its first name.
  const typed = words.join('');
  const isFullName = first.length > 0 && last.length > 0
    && [[...first, ...last], [...first, ...nickname, ...last]].some((parts) => parts.join('') === typed);
  if (isFullName) return USER_SEARCH_WEIGHTS.match.exact + USER_SEARCH_WEIGHTS.fullNameBonus;

  // A name of several words can also be typed as one: "vandenberg" for "van den Berg".
  const names = [first, nickname, last].flatMap((parts) => (parts.length > 1 ? [...parts, parts.join('')] : parts));

  let total = 0;
  let hasExactMemberId = false;
  for (const word of words) {
    const memberScore = scoreMemberId(word, user.memberId);
    if (memberScore === USER_SEARCH_WEIGHTS.match.exact) hasExactMemberId = true;
    const score = scoreWord(word, names, memberScore);
    if (score === 0) return 0;
    total += score;
  }

  return total / words.length + (hasExactMemberId ? USER_SEARCH_WEIGHTS.fullNameBonus : 0);
}

/**
 * Scores between 0 and 1 how likely a user is to buy again.
 * @param activity - Their purchases within the activity window, if any.
 * @param now - The time to measure the recency from.
 */
export function scoreActivity(activity: PurchaseActivity | undefined, now: Date): number {
  if (!activity) return 0;
  const weights = USER_SEARCH_WEIGHTS.activity;
  const days = Math.max(0, now.getTime() - activity.latest.getTime()) / MS_PER_DAY;
  return weights.recency * 0.5 ** (days / weights.recencyHalfLifeDays)
    + weights.frequency * (activity.count / (activity.count + weights.frequencyHalfPoint));
}

/** The start of the period in which purchases count for the ranking. */
export function activityWindowStart(now: Date): Date {
  return new Date(now.getTime() - USER_SEARCH_WEIGHTS.activity.windowDays * MS_PER_DAY);
}
