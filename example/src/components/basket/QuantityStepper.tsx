import { router } from 'expo-router';
import { type FC } from 'react';
import { StyleSheet, View } from 'react-native';

import { MOST_PIECES, type ItemLine } from '@/shop';
import { changeQuantity } from '@/store';
import { spacing } from '@/theme';

import { Button } from '../Button';

interface QuantityStepperProps {
  readonly line: ItemLine;
}

const QuantityStepper: FC<QuantityStepperProps> = ({ line }) => {
  const { id, name, quantity } = line;
  return (
    <View style={styles.stepper}>
      <Button
        kind="outline"
        label="−"
        spokenLabel={quantity === 1 ? `Remove ${name}` : `One fewer ${name}`}
        onPress={() => changeQuantity(id, quantity - 1)}
        style={styles.step}
      />
      <Button
        kind="plain"
        label={String(quantity)}
        spokenLabel={`${quantity} of ${name}. Type another quantity`}
        onPress={() => router.push({ pathname: '/quantity/[line]', params: { line: id } })}
        style={styles.quantity}
      />
      <Button
        kind="outline"
        label="+"
        disabled={quantity >= MOST_PIECES}
        spokenLabel={`One more ${name}`}
        onPress={() => changeQuantity(id, quantity + 1)}
        style={styles.step}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center' },
  step: { width: 56, paddingHorizontal: 0 },
  quantity: { minWidth: 56, paddingHorizontal: spacing.s },
});

export { QuantityStepper };
