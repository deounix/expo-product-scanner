import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { openDatabase } from '../database';
import { type SqlValue } from '../types';

let mockFile: string;

type Connection = Readonly<{
  execAsync: (sql: string) => Promise<void>;
  getAllAsync: (sql: string, params: readonly SqlValue[]) => Promise<readonly unknown[]>;
  runAsync: (sql: string, params: readonly SqlValue[]) => Promise<void>;
}>;

const mockConnect = (): Connection => {
  const sqlite = new DatabaseSync(mockFile);
  return {
    execAsync: async (sql) => sqlite.exec(sql),
    getAllAsync: async (sql, params) => sqlite.prepare(sql).all(...params),
    runAsync: async (sql, params): Promise<void> => {
      sqlite.prepare(sql).run(...params);
    },
  };
};

type ConnectionWithTransactions = Connection &
  Readonly<{
    withExclusiveTransactionAsync: (task: (own: Connection) => Promise<void>) => Promise<void>;
  }>;

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: async (): Promise<ConnectionWithTransactions> => ({
    ...mockConnect(),
    withExclusiveTransactionAsync: async (task): Promise<void> => {
      const own = mockConnect();
      await own.execAsync('BEGIN');
      await task(own);
      await own.execAsync('COMMIT');
    },
  }),
}));

beforeAll(() => {
  mockFile = join(mkdtempSync(join(tmpdir(), 'till-')), 'till.db');
});

afterAll(() => rmSync(join(mockFile, '..'), { recursive: true }));

it('waits for another write, on every connection', async () => {
  const database = await openDatabase();
  expect(await database.all('PRAGMA busy_timeout')).toMatchObject([{ timeout: 5000 }]);
  await database.transaction(async (transaction) => {
    expect(await transaction.all('PRAGMA busy_timeout')).toMatchObject([{ timeout: 5000 }]);
  });
});
