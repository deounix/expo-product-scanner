import { type FC } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { type Pricing, type WeightUnit } from '@/shop';
import { spacing, typography } from '@/theme';

import { Radio } from '../Radio';

type SoldBy = Pricing['kind'];

interface SoldByChoiceProps {
  readonly chosen: SoldBy | null;
  readonly unit: WeightUnit;
  readonly onChoose: (soldBy: SoldBy) => void;
}

const SoldByChoice: FC<SoldByChoiceProps> = ({ chosen, unit, onChoose }) => {
  return (
    <View accessibilityRole="radiogroup" style={styles.choice}>
      <Text accessibilityRole="header" style={typography.quiet}>
        How is it sold?
      </Text>
      <Radio
        label="By item"
        hint="Each one costs the same"
        checked={chosen === 'item'}
        onPress={() => onChoose('item')}
      />
      <Radio
        label="By weight"
        hint={`Price per ${unit === 'kg' ? 'kilogram' : 'pound'}, like fruit`}
        checked={chosen === 'weight'}
        onPress={() => onChoose('weight')}
      />
      <Radio
        label="Price typed each time"
        hint="No fixed price"
        checked={chosen === 'typed'}
        onPress={() => onChoose('typed')}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  choice: { gap: spacing.s },
});

export { SoldByChoice, type SoldBy };
