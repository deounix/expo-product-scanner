import { type FC } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { colors, LARGEST_LIST_SCALE, spacing, typography } from '@/theme';

interface InBasketProps {
  readonly quantity: number;
}

/** Takes the place of the number once everything in view was added. */
const InBasket: FC<InBasketProps> = ({ quantity }) => (
  <Animated.View accessible entering={FadeIn.duration(140)} style={styles.done}>
    <View style={styles.tick} />
    <Text maxFontSizeMultiplier={LARGEST_LIST_SCALE} style={[typography.strong, styles.words]}>
      {quantity} in basket
    </Text>
  </Animated.View>
);

const styles = StyleSheet.create({
  done: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.m },
  // The corner of a turned box.
  tick: {
    width: 10,
    height: 18,
    marginStart: spacing.xs,
    marginBottom: spacing.xs,
    borderRightWidth: 3,
    borderBottomWidth: 3,
    borderColor: colors.paid,
    transform: [{ rotate: '42deg' }],
  },
  words: { flexShrink: 1 },
});

export { InBasket };
