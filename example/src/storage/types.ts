type SqlValue = string | number | null | Uint8Array;

type Queries = Readonly<{
  /** Rows are unknown on purpose: parse them with a schema. */
  all: (sql: string, params?: readonly SqlValue[]) => Promise<readonly unknown[]>;
  run: (sql: string, params?: readonly SqlValue[]) => Promise<void>;
}>;

type Database = Queries &
  Readonly<{
    transaction: (task: (queries: Queries) => Promise<void>) => Promise<void>;
  }>;

export { type Database, type Queries, type SqlValue };
