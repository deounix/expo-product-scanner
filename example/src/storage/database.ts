import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { migrate } from './migrations';
import { type Database, type Queries } from './types';

/** Another write may be going on, such as an old photo being read again. Without this it fails at once. */
const WAIT_FOR_OTHERS: string = 'PRAGMA busy_timeout = 5000';

const queriesOn = (sqlite: SQLiteDatabase): Queries => ({
  all: (sql, params = []) => sqlite.getAllAsync<unknown>(sql, [...params]),
  run: async (sql, params = []): Promise<void> => {
    await sqlite.runAsync(sql, [...params]);
  },
});

const open = async (): Promise<Database> => {
  const sqlite = await openDatabaseAsync('till.db');
  await sqlite.execAsync(WAIT_FOR_OTHERS);
  await sqlite.execAsync('PRAGMA journal_mode = WAL');
  const database: Database = {
    ...queriesOn(sqlite),
    transaction: (task) =>
      sqlite.withExclusiveTransactionAsync(async (transaction) => {
        // Every transaction has a connection of its own.
        await transaction.execAsync(WAIT_FOR_OTHERS);
        await task(queriesOn(transaction));
      }),
  };
  await migrate(database);
  return database;
};

let opening: Promise<Database> | null = null;

const openDatabase = (): Promise<Database> => {
  opening ??= open().catch((error: unknown) => {
    opening = null;
    throw error;
  });
  return opening;
};

export { openDatabase };
