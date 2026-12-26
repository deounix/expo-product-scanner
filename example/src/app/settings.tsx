import { router } from 'expo-router';
import { useState, type FC } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, TextField, WeightUnitChoice } from '@/components';
import { changeCurrency, refuseDuringSale } from '@/services';
import { losesDigits, pricedProducts, priceIn, searchCurrencies, type Currency } from '@/shop';
import { useCurrencyStore, useProductStore } from '@/store';
import { colors, spacing, TOUCH_TARGET, typography } from '@/theme';
import { phoneMoneyFormat } from '@/utils';

const switchTo = async (currency: Currency): Promise<void> => {
  try {
    await changeCurrency(currency);
    router.back();
  } catch (error) {
    console.error('Changing the currency failed', error);
    Alert.alert('The currency wasn’t changed', 'Try again.');
  }
};

const whatHappensToPrices = (to: Currency): string => {
  const from = useCurrencyStore.getState().currency;
  const rounded = pricedProducts(useProductStore.getState().catalogue)
    .map(({ name, pricing: { price } }) => ({ name, price }))
    .filter(({ price }) => losesDigits(to, price, from))
    .sort((a, b) => a.price - b.price);
  const [cheapest] = rounded;
  if (cheapest === undefined) {
    return 'Prices keep their numbers and are not converted. Check them afterwards.';
  }
  const before = phoneMoneyFormat(from).typed(cheapest.price);
  const after = phoneMoneyFormat(to).typed(priceIn(to, cheapest.price, from));
  const count = rounded.length === 1 ? '1 price is' : `${rounded.length} prices are`;
  return `Prices are not converted, and ${count} rounded: ${cheapest.name} goes from ${before} to ${after}. This can’t be undone.`;
};

const choose = (currency: Currency): void => {
  if (refuseDuringSale('The currency can change once the basket is empty.')) return;
  if (useProductStore.getState().catalogue.byId.size === 0) {
    void switchTo(currency);
    return;
  }
  Alert.alert(`Use ${currency.name}?`, whatHappensToPrices(currency), [
    { text: 'Cancel', style: 'cancel' },
    { text: `Use ${currency.code}`, onPress: (): void => void switchTo(currency) },
  ]);
};

const SettingsScreen: FC = () => {
  const current = useCurrencyStore((store) => store.currency);
  const [query, setQuery] = useState<string>('');

  return (
    <View style={styles.screen}>
      <Text style={typography.body}>
        Now using {current.name} ({current.code})
      </Text>
      <TextField
        label="Find a currency"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
      />
      <FlatList
        data={searchCurrencies(query)}
        keyExtractor={({ code }) => code}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: item.code === current.code }}
            onPress={() => choose(item)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Text
              style={[
                item.code === current.code ? typography.strong : typography.body,
                styles.name,
              ]}
            >
              {item.name}
            </Text>
            <Text style={typography.price}>{item.code}</Text>
          </Pressable>
        )}
      />
      <WeightUnitChoice />
      <Button kind="plain" label="Licences" onPress={() => router.push('/licences')} />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, padding: spacing.l, gap: spacing.m },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    minHeight: TOUCH_TARGET,
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  pressed: { opacity: 0.6 },
  name: { flex: 1 },
});

export { SettingsScreen as default };
