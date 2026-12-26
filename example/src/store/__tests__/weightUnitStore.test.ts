import { loadWeightUnit as readStoredUnit, storeWeightUnit } from '@/storage';

import { changeWeightUnit, loadWeightUnit, useWeightUnitStore } from '../weightUnitStore';

jest.mock('@/storage');

const stored = jest.mocked(readStoredUnit);
const store = jest.mocked(storeWeightUnit);

beforeEach(() => store.mockReset());

it('starts with kilograms, wherever the phone is from', async () => {
  useWeightUnitStore.setState({ unit: 'lb' });
  stored.mockResolvedValue(null);
  await loadWeightUnit();
  expect(useWeightUnitStore.getState().unit).toBe('kg');
});

it('comes back with the unit that was chosen', async () => {
  stored.mockResolvedValue('lb');
  await loadWeightUnit();
  expect(useWeightUnitStore.getState().unit).toBe('lb');
  expect(store).not.toHaveBeenCalled();
});

it('keeps the old unit when the new one cannot be stored', async () => {
  useWeightUnitStore.setState({ unit: 'kg' });
  store.mockRejectedValue(new Error('disk full'));
  await expect(changeWeightUnit('lb')).rejects.toThrow('disk full');
  expect(useWeightUnitStore.getState().unit).toBe('kg');
});
