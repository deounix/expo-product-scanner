import { useLocales } from 'expo-localization';

import { moneyFormat, type MoneyFormat } from '@/shop';
import { useCurrencyStore } from '@/store';

const useMoney = (): MoneyFormat => {
  const currency = useCurrencyStore((store) => store.currency);
  const [{ languageTag }] = useLocales();
  return moneyFormat(languageTag, currency);
};

export { useMoney };
