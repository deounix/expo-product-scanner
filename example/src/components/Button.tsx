import { type FC } from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { colors, spacing, TOUCH_TARGET, typography } from '@/theme';

type ButtonKind = 'main' | 'paid' | 'outline' | 'removal' | 'plain' | 'header';

interface ButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  readonly kind?: ButtonKind;
  readonly disabled?: boolean;
  /** When the visible label is not enough on its own. */
  readonly spokenLabel?: string;
  /** An amount of money after the label. */
  readonly sum?: string | undefined;
  /** As far as the text follows the text size of the phone. */
  readonly maxFontSizeMultiplier?: number;
  readonly style?: StyleProp<ViewStyle>;
}

const Button: FC<ButtonProps> = ({
  label,
  onPress,
  kind = 'main',
  disabled = false,
  spokenLabel = label,
  sum,
  maxFontSizeMultiplier,
  style,
}) => {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spokenLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        styles[kind],
        sum !== undefined && styles.withSum,
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[typography.action, labels[kind]]}>
        {label}
      </Text>
      {sum !== undefined && (
        <Text
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          style={[typography.price, labels[kind]]}
        >
          {sum}
        </Text>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  button: {
    minHeight: TOUCH_TARGET,
    paddingHorizontal: spacing.l,
    paddingVertical: spacing.s,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
  },
  // On two lines once there is no room beside each other.
  withSum: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'center',
    justifyContent: 'space-evenly',
    columnGap: spacing.s,
  },
  main: { backgroundColor: colors.ink },
  paid: { backgroundColor: colors.paid },
  outline: { borderWidth: 2, borderColor: colors.ink },
  removal: {},
  plain: {},
  header: { paddingHorizontal: spacing.s },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.35 },
});

const labels = StyleSheet.create({
  main: { color: colors.ground, textAlign: 'center' },
  paid: { color: colors.ground, textAlign: 'center' },
  outline: { textAlign: 'center' },
  removal: { color: colors.removal, textAlign: 'center' },
  plain: { textDecorationLine: 'underline', textAlign: 'center' },
  header: {},
});

export { Button, type ButtonProps };
