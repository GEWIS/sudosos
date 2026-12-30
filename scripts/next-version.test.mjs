import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextRelease } from './next-version.mjs';

const january = new Date('2027-01-15T12:00:00Z');
const release = (options) => nextRelease({ now: january, tags: [], headTags: [], ...options });

test('starts each month at 01', () => {
  assert.equal(release({}).version, '20270101');
  assert.equal(release({ tags: ['20261203', '20261204'] }).version, '20270101');
});

test('continues after the highest number of the month, also when one is missing', () => {
  assert.equal(release({ tags: ['20270101'] }).version, '20270102');
  assert.equal(release({ tags: ['20270103', '20270101'] }).version, '20270104');
  assert.equal(release({ tags: ['20270109'] }).version, '20270110');
});

test('ignores every other tag', () => {
  const tags = ['v2.5.0', 'v2', 'v20270107', '20270107-rc', '202701', '2027010108', 'next-final'];
  assert.equal(release({ tags }).version, '20270101');
});

test('takes the month from Amsterdam time', () => {
  const version = (now) => release({ now: new Date(now) }).version;
  assert.equal(version('2026-12-31T22:59:59Z'), '20261201');
  assert.equal(version('2026-12-31T23:00:00Z'), '20270101');
  assert.equal(version('2027-06-30T21:59:59Z'), '20270601');
  assert.equal(version('2027-06-30T22:00:00Z'), '20270701');
});

test('keeps the version of a commit that is already tagged', () => {
  const tags = ['20261204', '20270101'];
  assert.deepEqual(release({ tags, headTags: ['v2', '20261204'] }), {
    version: '20261204',
    previous: '',
  });
});

test('refuses a hundredth release in one month', () => {
  assert.throws(() => release({ tags: ['20270199'] }), /99 releases/);
});

test('skips the backend version that the same commit just got', () => {
  const tags = ['v2.7.0', 'v3.0.0'];
  assert.equal(release({ tags, headTags: ['v3.0.0'] }).previous, 'v2.7.0');
});

test('names the release before it, across months and from the last v2 release', () => {
  assert.equal(release({ tags: ['v2.5.0', '20261204', '20270101'] }).previous, '20270101');
  assert.equal(release({ tags: ['v2.5.0', '20261204'] }).previous, '20261204');
  assert.equal(release({ tags: ['v2.9.0', 'v2.10.1', 'v2.10.0', 'v2', 'v2.11'] }).previous, 'v2.10.1');
  assert.equal(release({}).previous, '');
});
