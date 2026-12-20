import { config as loadEnv } from 'dotenv';

// Must match the SQLite default logic in test/setup.ts.
export function usesInMemoryDatabase(): boolean {
  loadEnv();
  const connection = process.env.TYPEORM_CONNECTION;
  return !connection || (connection === 'better-sqlite3'
    && (process.env.SKIP_SQLITE_DEFAULTS !== 'true' || process.env.TYPEORM_DATABASE === ':memory:'));
}
