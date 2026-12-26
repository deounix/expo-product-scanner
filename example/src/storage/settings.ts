import { z } from 'zod';

import { type Queries } from './types';

type Setting = 'basket' | 'currency' | 'weight_unit';

const settingRows = z.array(z.object({ value: z.string() }));

const loadSetting = async (database: Queries, key: Setting): Promise<string | null> => {
  const rows = settingRows.parse(
    await database.all('SELECT value FROM settings WHERE key = ?', [key]),
  );
  return rows[0]?.value ?? null;
};

const storeSetting = (database: Queries, key: Setting, value: string): Promise<void> =>
  database.run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );

export { loadSetting, storeSetting };
