import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const worker = readFileSync(new URL('./service-worker.js', import.meta.url), 'utf8');

function publicFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return {
        name: path.relative(dir, file).split(path.sep).join('/'),
        content: readFileSync(file),
      };
    });
}

export function serviceWorkerSource(files) {
  const sorted = files.toSorted((a, b) => (a.name < b.name ? -1 : 1));
  const hash = createHash('sha256').update(worker);
  for (const { name, content } of sorted) hash.update(name).update('\0').update(content);
  const names = sorted
    .map(({ name }) => name)
    .filter((name) => name !== 'index.html' && !name.startsWith('sounds/'));
  return [
    `const VERSION = ${JSON.stringify(hash.digest('hex').slice(0, 16))};`,
    `const FILES = ${JSON.stringify(names)};`,
    worker,
  ].join('\n');
}

export function offlinePage() {
  let publicDir = '';
  return {
    name: 'sudosos-offline-page',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const built = Object.values(bundle)
          .filter(({ fileName }) => !fileName.endsWith('.map'))
          .map((output) => ({
            name: output.fileName,
            content: output.type === 'chunk' ? output.code : output.source,
          }));
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: serviceWorkerSource([...built, ...publicFiles(publicDir)]),
        });
      },
    },
  };
}
