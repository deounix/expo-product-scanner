import { create } from 'zustand';

import { type WeightUnit } from '@/shop';
import { loadWeightUnit as readStoredUnit, openDatabase, storeWeightUnit } from '@/storage';

type WeightUnitStore = Readonly<{ unit: WeightUnit }>;

const useWeightUnitStore = create<WeightUnitStore>(() => ({ unit: 'kg' }));

const changeWeightUnit = async (unit: WeightUnit): Promise<void> => {
  await storeWeightUnit(await openDatabase(), unit);
  useWeightUnitStore.setState({ unit });
};

const loadWeightUnit = async (): Promise<void> => {
  // Not from the phone's region: many phones outside the United States are set to English (US).
  useWeightUnitStore.setState({ unit: (await readStoredUnit(await openDatabase())) ?? 'kg' });
};

export { changeWeightUnit, loadWeightUnit, useWeightUnitStore };
