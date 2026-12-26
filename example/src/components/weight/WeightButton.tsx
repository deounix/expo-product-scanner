import { type FC } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { useWeightFormat } from '@/hooks';
import { type WeightUnit } from '@/shop';
import { colors, spacing, TOUCH_TARGET, typography } from '@/theme';

interface WeightButtonProps {
  readonly name: string;
  readonly weight: number;
  readonly unit: WeightUnit;
  readonly onPress: () => void;
  readonly smaller?: boolean;
}

const WeightButton: FC<WeightButtonProps> = ({ name, weight, unit, onPress, smaller = false }) => {
  const weights = useWeightFormat(unit);
  const full = weights.full(weight);
  const small = weights.small(weight);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${full}, ${small}. Change the weight`}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Text maxFontSizeMultiplier={1.3} style={smaller ? typography.price : typography.sum}>
        {full}
      </Text>
      <Text maxFontSizeMultiplier={1.3} style={[typography.quiet, styles.small]}>
        {small}
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  button: {
    minWidth: TOUCH_TARGET,
    minHeight: TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.s,
    borderWidth: 2,
    borderRadius: 4,
    borderColor: colors.ink,
  },
  pressed: { opacity: 0.6 },
  small: { color: colors.ink },
});

export { WeightButton };
