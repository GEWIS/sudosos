import { config as loadEnv } from 'dotenv';

// Must match the SQLite default logic in test/setup.ts.
export function usesInMemoryDatabase(): boolean {
  loadEnv({ quiet: true });
  const connection = process.env.TYPEORM_CONNECTION;
  return !connection || (connection === 'better-sqlite3'
    && (process.env.SKIP_SQLITE_DEFAULTS !== 'true' || process.env.TYPEORM_DATABASE === ':memory:'));
}

// Each worker gets its own database: in-memory SQLite automatically, or
// `<TYPEORM_DATABASE>-w<poolId>` on MariaDB when TYPEORM_TEST_WORKERS > 1.
export function maxTestWorkers(): number {
  if (usesInMemoryDatabase()) return 4;
  if (process.env.TYPEORM_CONNECTION === 'mariadb') {
    const workers = Number(process.env.TYPEORM_TEST_WORKERS);
    if (Number.isInteger(workers) && workers > 1) return workers;
  }
  return 1;
}
