import { z } from 'zod';

import { type WeightUnit } from '@/shop';

import { loadSetting, storeSetting } from './settings';
import { type Database } from './types';

const weightUnit = z.enum(['kg', 'lb']);

const loadWeightUnit = async (database: Database): Promise<WeightUnit | null> =>
  weightUnit.safeParse(await loadSetting(database, 'weight_unit')).data ?? null;

const storeWeightUnit = (database: Database, unit: WeightUnit): Promise<void> =>
  storeSetting(database, 'weight_unit', unit);

export { loadWeightUnit, storeWeightUnit, weightUnit };
