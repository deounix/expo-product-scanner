import { type FC } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { refuseDuringSale } from '@/services';
import { pricedProducts, type WeightUnit } from '@/shop';
import { changeWeightUnit, useCurrencyStore, useProductStore, useWeightUnitStore } from '@/store';
import { typography } from '@/theme';
import { phoneMoneyFormat } from '@/utils';

import { Radio } from '../Radio';

const NAMES: Readonly<Record<WeightUnit, string>> = { kg: 'Kilograms', lb: 'Pounds' };

const switchTo = async (unit: WeightUnit): Promise<void> => {
  try {
    await changeWeightUnit(unit);
  } catch (error) {
    console.error('Changing the weight unit failed', error);
    Alert.alert('The weight unit wasn’t changed', 'Try again.');
  }
};

const choose = (to: WeightUnit): void => {
  const { unit: from } = useWeightUnitStore.getState();
  if (to === from) return;
  if (refuseDuringSale('The weight unit can change once the basket is empty.')) return;
  const example = pricedProducts(useProductStore.getState().catalogue).find(
    ({ pricing }) => pricing.kind === 'weight',
  );
  if (example === undefined) {
    void switchTo(to);
    return;
  }
  const price = phoneMoneyFormat(useCurrencyStore.getState().currency).price(example.pricing.price);
  Alert.alert(
    `Weigh in ${NAMES[to].toLowerCase()}?`,
    `Prices are not converted. ${example.name} is ${price} per ${from} now and will be ${price} per ${to}. Correct the prices of everything sold by weight afterwards.`,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: `Use ${to}`, onPress: (): void => void switchTo(to) },
    ],
  );
};

const WeightUnitChoice: FC = () => {
  const unit = useWeightUnitStore((store) => store.unit);
  return (
    <View accessibilityRole="radiogroup">
      <Text accessibilityRole="header" style={typography.quiet}>
        Weigh in
      </Text>
      <View style={styles.units}>
        <Radio
          label={NAMES.kg}
          checked={unit === 'kg'}
          onPress={() => choose('kg')}
          style={styles.unit}
        />
        <Radio
          label={NAMES.lb}
          checked={unit === 'lb'}
          onPress={() => choose('lb')}
          style={styles.unit}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  units: { flexDirection: 'row' },
  unit: { flex: 1 },
});

export { WeightUnitChoice };
