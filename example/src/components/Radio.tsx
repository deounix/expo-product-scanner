import { type FC } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, spacing, TOUCH_TARGET, typography } from '@/theme';

interface RadioProps {
  readonly label: string;
  readonly hint?: string;
  readonly checked: boolean;
  readonly onPress: () => void;
  readonly style?: StyleProp<ViewStyle>;
}

const Radio: FC<RadioProps> = ({ label, hint, checked, onPress, style }) => {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, style]}
    >
      <View style={styles.ring}>{checked && <View style={styles.dot} />}</View>
      <View style={styles.text}>
        <Text style={typography.strong}>{label}</Text>
        {hint !== undefined && <Text style={typography.quiet}>{hint}</Text>}
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.m, minHeight: TOUCH_TARGET },
  pressed: { opacity: 0.6 },
  ring: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderRadius: 13,
    borderColor: colors.ink,
  },
  dot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.ink },
  text: { flex: 1 },
});

export { Radio };
