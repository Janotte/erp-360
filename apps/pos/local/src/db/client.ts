import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';

import { migratePosDb } from './migrate.js';
import * as schema from './schema.js';

export function openPosDb(filePath: string) {
  const sqlite = new Database(filePath);

  try {
    sqlite.pragma('foreign_keys = ON');
    sqlite.pragma('journal_mode = WAL');
    migratePosDb(sqlite);
  } catch (error) {
    sqlite.close();
    throw error;
  }

  const db = drizzle(sqlite, { schema });

  return {
    db,
    sqlite,
    close: () => sqlite.close(),
  };
}

export type PosDatabase = ReturnType<typeof openPosDb>['db'];
