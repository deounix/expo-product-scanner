import { router } from 'expo-router';
import { useEffect, type FC } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Footer, QuantityStepper, SumLine, WeightButton } from '@/components';
import { useAnnouncement, useMoney } from '@/hooks';
import { basketTotal, itemCount, lineTotal, type BasketLine, type WeighedLine } from '@/shop';
import { emptyBasket, forgetRemoval, removeFromBasket, undoRemoval, useBasketStore } from '@/store';
import { colors, spacing, typography } from '@/theme';
import { unbrokenEnd } from '@/utils';

const askToEmpty = (count: number): void => {
  Alert.alert(`Remove all ${count} items?`, 'This can’t be undone.', [
    { text: 'Keep them', style: 'cancel' },
    { text: 'Remove all', style: 'destructive', onPress: emptyBasket },
  ]);
};

const changeWeightOf = ({ id }: WeighedLine): void => {
  router.push({ pathname: '/weight/[line]', params: { line: id } });
};

interface AmountProps {
  readonly line: BasketLine;
}

const Amount: FC<AmountProps> = ({ line }) => {
  switch (line.kind) {
    case 'item':
      return <QuantityStepper line={line} />;
    case 'weight':
      return <WeightButton {...line} onPress={() => changeWeightOf(line)} />;
    case 'typed':
      return <Text style={[typography.quiet, styles.name]}>Price typed</Text>;
  }
};

interface LineProps {
  readonly line: BasketLine;
}

const Line: FC<LineProps> = ({ line }) => {
  const money = useMoney();
  const print = (
    <View style={styles.row}>
      <Text style={[typography.strong, styles.name]}>{unbrokenEnd(line.name)}</Text>
      <Text style={typography.price}>{money.price(lineTotal(line))}</Text>
    </View>
  );
  return (
    <View style={styles.line}>
      {line.kind === 'weight' ? (
        <Pressable accessible={false} onPress={() => changeWeightOf(line)}>
          {print}
          <Text style={typography.quiet}>
            {money.price(line.price)} per {line.unit}
          </Text>
        </Pressable>
      ) : (
        print
      )}
      <View style={[styles.row, styles.wrapping]}>
        <Amount line={line} />
        <Button
          kind="removal"
          label="Remove"
          spokenLabel={`Remove ${line.name}`}
          onPress={() => removeFromBasket(line.id)}
        />
      </View>
    </View>
  );
};

const UndoRemoval: FC = () => {
  const removed = useBasketStore((store) => store.removed);
  useAnnouncement(removed === null ? null : `${removed.line.name} removed`);
  if (removed === null) return null;
  return (
    <View style={styles.undo}>
      <Text numberOfLines={2} style={[typography.body, styles.name]}>
        {removed.line.name} removed
      </Text>
      <Button kind="plain" label="Put it back" onPress={undoRemoval} />
    </View>
  );
};

const BasketScreen: FC = () => {
  const basket = useBasketStore((store) => store.basket);
  const money = useMoney();
  useEffect(() => forgetRemoval, []);

  return (
    <View style={styles.screen}>
      <FlatList
        data={basket}
        keyExtractor={({ id }) => id}
        renderItem={({ item }) => <Line line={item} />}
        ListEmptyComponent={
          <Text style={[typography.body, styles.empty]}>The basket is empty.</Text>
        }
        ListFooterComponent={
          basket.length > 1 ? (
            <Button
              kind="removal"
              label="Empty the basket"
              onPress={() => askToEmpty(itemCount(basket))}
              style={styles.emptying}
            />
          ) : undefined
        }
        contentContainerStyle={styles.lines}
      />
      <UndoRemoval />
      <Footer>
        <SumLine label="Total" sum={money.price(basketTotal(basket))} sumStyle={styles.sum} />
        <Button
          kind="paid"
          label="Take payment"
          disabled={basket.length === 0}
          onPress={() => router.push('/payment')}
        />
      </Footer>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ground },
  lines: { paddingHorizontal: spacing.l },
  empty: { paddingVertical: spacing.xl },
  emptying: { marginVertical: spacing.m },
  line: {
    paddingVertical: spacing.m,
    gap: spacing.s,
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.m,
  },
  wrapping: { flexWrap: 'wrap' },
  name: { flex: 1 },
  undo: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingStart: spacing.l,
    borderTopWidth: 1,
    borderColor: colors.line,
  },
  sum: { fontSize: 48, lineHeight: 60 },
});

export { BasketScreen as default };
