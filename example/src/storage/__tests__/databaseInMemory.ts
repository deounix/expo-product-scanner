import { DatabaseSync } from 'node:sqlite';

import { type Database, type Queries } from '../types';

const databaseInMemory = (): Database => {
  const sqlite = new DatabaseSync(':memory:');
  const queries: Queries = {
    all: async (sql, params = []) => sqlite.prepare(sql).all(...params),
    run: async (sql, params = []): Promise<void> => {
      sqlite.prepare(sql).run(...params);
    },
  };
  return {
    ...queries,
    transaction: async (task): Promise<void> => {
      sqlite.exec('BEGIN');
      try {
        await task(queries);
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
};

export { databaseInMemory };
