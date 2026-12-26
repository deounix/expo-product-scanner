import { type FC } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { usePop } from '@/hooks';
import { type Product } from '@/shop';
import { changePieces } from '@/store';
import { colors, priceFont, spacing, TOUCH_TARGET, typography } from '@/theme';

interface StepProps {
  readonly sign: '−' | '+';
  readonly spokenLabel: string;
  readonly disabled: boolean;
  readonly larger: boolean;
  readonly onPress: () => void;
}

const Step: FC<StepProps> = ({ sign, spokenLabel, disabled, larger, onPress }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={spokenLabel}
    accessibilityState={{ disabled }}
    disabled={disabled}
    onPress={onPress}
    style={({ pressed }) => [styles.step, larger && styles.largerStep, pressed && styles.pressed]}
  >
    <Text allowFontScaling={false} style={[typography.heading, disabled && styles.disabled]}>
      {sign}
    </Text>
  </Pressable>
);

interface PieceStepperProps {
  readonly product: Product;
  readonly pieces: number;
  readonly most: number;
  readonly larger?: boolean;
}

/** The camera counts the packs, and the cashier can correct it. */
const PieceStepper: FC<PieceStepperProps> = ({ product, pieces, most, larger = false }) => {
  const { id, name } = product;
  const pop = usePop(id, pieces);
  const several = pieces > 1;
  return (
    <View style={styles.stepper}>
      <Step
        sign="−"
        spokenLabel={`One fewer ${name}`}
        disabled={pieces <= 1}
        larger={larger}
        onPress={() => changePieces(id, pieces - 1)}
      />
      <View
        accessible
        accessibilityLabel={`${pieces} ${name}`}
        style={[styles.number, larger && styles.largerNumber, several && styles.several]}
      >
        <Animated.View style={pop}>
          <Text
            maxFontSizeMultiplier={1.2}
            style={[
              larger ? typography.sum : typography.price,
              priceFont,
              several && styles.severalText,
            ]}
          >
            ×{pieces}
          </Text>
        </Animated.View>
      </View>
      <Step
        sign="+"
        spokenLabel={`One more ${name}`}
        disabled={pieces >= most}
        larger={larger}
        onPress={() => changePieces(id, pieces + 1)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', borderWidth: 2, borderRadius: 4, borderColor: colors.ink },
  step: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  largerStep: { width: TOUCH_TARGET, minHeight: TOUCH_TARGET },
  pressed: { opacity: 0.5 },
  disabled: { opacity: 0.3 },
  number: {
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  largerNumber: { minWidth: 64 },
  several: { backgroundColor: colors.ink },
  severalText: { color: colors.ground },
});

export { PieceStepper };
