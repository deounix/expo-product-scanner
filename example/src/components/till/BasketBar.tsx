import { router } from 'expo-router';
import { type FC } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useMoney } from '@/hooks';
import { basketTotal, itemCount } from '@/shop';
import { useBasketStore } from '@/store';
import { colors, spacing, typography } from '@/theme';
import { BASKET_BAR_HEIGHT } from '@/utils';

const BasketBar: FC = () => {
  const basket = useBasketStore((store) => store.basket);
  const money = useMoney();
  const { bottom } = useSafeAreaInsets();
  const count = itemCount(basket);
  const items = count === 1 ? '1 item' : `${count} items`;
  const total = money.price(basketTotal(basket));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count === 0 ? 'Basket is empty' : `Open basket, ${items}, ${total}`}
      accessibilityState={{ disabled: count === 0 }}
      disabled={count === 0}
      onPress={() => router.push('/basket')}
      style={({ pressed }) => [
        styles.bar,
        { minHeight: BASKET_BAR_HEIGHT + bottom, paddingBottom: bottom + spacing.m },
        pressed && styles.pressed,
      ]}
    >
      <Text maxFontSizeMultiplier={1.4} style={[typography.action, styles.text]}>
        {count === 0 ? 'Basket is empty' : `Basket, ${items}`}
      </Text>
      {count > 0 && (
        <Text
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.4}
          numberOfLines={1}
          style={[typography.sum, styles.total]}
        >
          {total}
        </Text>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.m,
    paddingHorizontal: spacing.l,
    paddingTop: spacing.m,
    backgroundColor: colors.ink,
  },
  pressed: { opacity: 0.85 },
  text: { color: colors.ground, flexShrink: 1 },
  // A number must not break, so the words beside it do.
  total: { color: colors.ground, maxWidth: '70%' },
});

export { BasketBar };
