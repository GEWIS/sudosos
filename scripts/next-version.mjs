import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CALENDAR = /^\d{8}$/;
const SEMVER = /^v(\d+)\.(\d+)\.(\d+)$/;

function monthInAmsterdam(now) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Europe/Amsterdam',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const part = (type) => parts.find((entry) => entry.type === type).value;
  return `${part('year')}${part('month')}`;
}

function newestSemver(tags) {
  const numbers = (tag) => SEMVER.exec(tag).slice(1).map(Number);
  return tags
    .filter((tag) => SEMVER.test(tag))
    .sort((a, b) => {
      const [left, right] = [numbers(a), numbers(b)];
      return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
    })
    .at(-1);
}

/**
 * Picks the `YYYYMMNN` version of the v2 apps for the commit being released, and the release
 * before it.
 * A commit that already has a version keeps it, so a re-run finishes the same release.
 */
export function nextRelease({ now, tags, headTags }) {
  const releases = tags.filter((tag) => CALENDAR.test(tag)).sort();
  const month = monthInAmsterdam(now);

  let version = headTags.filter((tag) => CALENDAR.test(tag)).sort().at(-1);
  if (!version) {
    const last = releases.filter((tag) => tag.startsWith(month)).at(-1);
    const number = last ? Number(last.slice(6)) + 1 : 1;
    if (number > 99) throw new Error(`${month} already has 99 releases.`);
    version = `${month}${String(number).padStart(2, '0')}`;
  }

  const earlierSemver = tags.filter((tag) => !headTags.includes(tag));
  const previous =
    releases.filter((tag) => tag < version).at(-1) ?? newestSemver(earlierSemver) ?? '';
  return { version, previous };
}

/** Prints `version=` and `previous=` lines for `$GITHUB_OUTPUT`. */
function main() {
  const tags = (...args) =>
    execFileSync('git', ['tag', ...args], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const { version, previous } = nextRelease({
    now: new Date(),
    tags: tags('--list'),
    headTags: tags('--points-at', 'HEAD'),
  });
  process.stdout.write(`version=${version}\nprevious=${previous}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
