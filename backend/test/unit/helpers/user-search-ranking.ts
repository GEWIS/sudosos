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

import { expect } from 'chai';
import {
  PurchaseActivity, scoreActivity, scoreNameMatch, SearchableUser, toSearchWords, USER_SEARCH_WEIGHTS,
} from '../../../src/helpers/user-search-ranking';

const { match, fullNameBonus, activity: activityWeights } = USER_SEARCH_WEIGHTS;

describe('user search ranking', () => {
  const user = (firstName: string, lastName = '', extra: Partial<SearchableUser> = {}): SearchableUser => (
    { firstName, lastName, ...extra });
  const score = (search: string, target: SearchableUser) => scoreNameMatch(toSearchWords(search), target);

  describe('toSearchWords', () => {
    it('should ignore case, accents and special letters', () => {
      expect(toSearchWords('  Zoë ÅSTRÖM  Søren Łukasz Groß ')).to.deep.equal(['zoe', 'astrom', 'soren', 'lukasz', 'gross']);
      // The same letter as one character and as a letter with a combining accent.
      expect(toSearchWords('e\u0301')).to.deep.equal(toSearchWords('\u00e9'));
    });

    it('should drop apostrophes and split on other symbols', () => {
      expect(toSearchWords('Anne-Marie O’Brien O\'Brien O´Brien')).to.deep.equal(['anne', 'marie', 'obrien', 'obrien', 'obrien']);
      expect(toSearchWords('%_\\')).to.deep.equal([]);
    });
  });

  describe('scoreNameMatch', () => {
    it('should rank exact above prefix above substring above typo', () => {
      const target = user('Marijn', 'Bakker');
      expect(score('marijn', target)).to.equal(match.exact);
      expect(score('mari', target)).to.equal(match.prefix);
      expect(score('rijn', target)).to.equal(match.substring);
      expect(score('marjin', target)).to.equal(match.oneTypo);
      expect(match.exact).to.be.greaterThan(match.prefix);
      expect(match.prefix).to.be.greaterThan(match.substring);
      expect(match.substring).to.be.greaterThan(match.oneTypo);
      expect(match.oneTypo).to.be.greaterThan(match.twoTypos);
    });

    it('should match every typed word, in any order', () => {
      const target = user('Elias', 'de Wit');
      expect(score('Elias de Wit', target)).to.equal(match.exact + fullNameBonus);
      expect(score('wit elias', target)).to.equal(match.exact);
      expect(score('Elias de Wi', target)).to.equal((match.exact + match.exact + match.prefix) / 3);
      expect(score('Elias de Groot', target)).to.equal(0);
      expect(score('Elias de Wit', user('Elias', 'Jansen'))).to.equal(0);
    });

    it('should prefer the complete name', () => {
      expect(score('jan berg', user('Jan', 'Berg'))).to.be.greaterThan(score('jan berg', user('Jan', 'van den Berg')));
    });

    it('should match a nickname, also in the full name', () => {
      const target = user('Johannes', 'Smit', { nickname: 'Hansie' });
      expect(score('hansie', target)).to.equal(match.exact);
      expect(score('johannes hansie smit', target)).to.equal(match.exact + fullNameBonus);
      expect(score('johannes smit', target)).to.equal(match.exact + fullNameBonus);
    });

    it('should match a name of several words that is typed as one', () => {
      expect(score('vandenberg', user('Jan', 'van den Berg'))).to.equal(match.exact);
      expect(score('annemarie', user('Anne-Marie', 'Smit'))).to.equal(match.exact);
    });

    it('should match a complete name that is typed without spaces', () => {
      expect(score('janberg', user('Jan', 'Berg'))).to.equal(match.exact + fullNameBonus);
      expect(score('eliasdewit', user('Elias', 'de Wit'))).to.equal(match.exact + fullNameBonus);
      expect(score('johanneshansiesmit', user('Johannes', 'Smit', { nickname: 'Hansie' })))
        .to.equal(match.exact + fullNameBonus);
      // The end of one name and the start of the next do not form a name.
      expect(score('anna', user('Johan', 'Naber'))).to.equal(0);
    });

    it('should tolerate more typos in longer words', () => {
      expect(score('jhon', user('John'))).to.equal(match.oneTypo);
      expect(score('jon', user('Jan'))).to.equal(0);
      expect(score('kristian', user('Christiaan'))).to.equal(0);
      expect(score('cristian', user('Christiaan'))).to.equal(match.twoTypos);
      expect(score('petre', user('Petra'))).to.equal(match.oneTypo);
      expect(score('potro', user('Petra'))).to.equal(0);
    });

    it('should tolerate a typo in an unfinished word', () => {
      expect(score('alexnad', user('Alexander'))).to.equal(match.oneTypo);
      expect(score('alxe', user('Alexander'))).to.equal(0);
    });

    it('should not give the full name bonus to an account without a last name', () => {
      expect(score('bart', user('Bart'))).to.equal(match.exact);
      expect(score('anne-marie', user('Anne-Marie'))).to.equal(match.exact);
    });

    it('should match the start of the member number, without typos', () => {
      const target = user('Jan', 'Smit', { memberId: 12345 });
      expect(score('12345', target)).to.equal(match.exact + fullNameBonus);
      expect(score('m12345', target)).to.equal(match.exact + fullNameBonus);
      expect(score('jan 12345', target)).to.equal(match.exact + fullNameBonus);
      expect(score('123', target)).to.equal(match.prefix);
      expect(score('2345', target)).to.equal(0);
      expect(score('12346', target)).to.equal(0);
      expect(score('12345', user('Jan'))).to.equal(0);
      expect(score('piet 12345', target)).to.equal(0);
    });

    it('should match nothing without words', () => {
      expect(score('%', user('Jan'))).to.equal(0);
    });
  });

  describe('scoreActivity', () => {
    const now = new Date('2026-06-01T12:00:00.000Z');
    const activity = (count: number, daysAgo: number): PurchaseActivity => (
      { count, latest: new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000) });

    it('should prefer recent and frequent buyers', () => {
      expect(scoreActivity(undefined, now)).to.equal(0);
      expect(scoreActivity(activity(3, 1), now)).to.be.greaterThan(scoreActivity(activity(3, 30), now));
      expect(scoreActivity(activity(20, 5), now)).to.be.greaterThan(scoreActivity(activity(2, 5), now));
    });

    it('should halve the recency and frequency scores at the configured points', () => {
      const { recency, frequency, recencyHalfLifeDays, frequencyHalfPoint } = activityWeights;
      expect(scoreActivity(activity(frequencyHalfPoint, recencyHalfLifeDays), now))
        .to.be.closeTo((recency + frequency) / 2, 1e-9);
    });

    it('should never exceed 1, also for a purchase in the future', () => {
      expect(scoreActivity(activity(100000, -5), now)).to.be.at.most(1);
    });
  });
});
