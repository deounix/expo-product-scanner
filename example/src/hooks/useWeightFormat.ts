import { useLocales } from 'expo-localization';

import { weightFormat, type WeightFormat, type WeightUnit } from '@/shop';

const useWeightFormat = (unit: WeightUnit): WeightFormat => {
  const [{ languageTag }] = useLocales();
  return weightFormat(languageTag, unit);
};

export { useWeightFormat };
