import { type FC } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useMoney, useTogether } from '@/hooks';
import { type Product } from '@/shop';
import { addAllShown } from '@/store';
import { spacing, typography } from '@/theme';
import { buttonTextScale, canAddTogether } from '@/utils';

import { Button } from '../Button';

interface ListActionsProps {
  readonly products: readonly Product[];
  /** Ids of those in the basket. */
  readonly added: readonly string[];
  /** How many things the camera is not sure about. */
  readonly doubtful: number;
  readonly onDismiss: () => void;
}

/** What the cashier still has to do by hand, or null. */
const leftOut = (others: readonly Product[], doubtful: number): string | null => {
  const [first] = others;
  const count = others.length + doubtful;
  if (count === 0) return null;
  if (count > 1) return `Not included: ${count} others`;
  return first === undefined
    ? 'Not included: the one the camera isn’t sure about'
    : `Not included: ${first.name}`;
};

/** Below the list, where they stay while products come and go. */
const ListActions: FC<ListActionsProps> = ({ products, added, doubtful, onDismiss }) => {
  const money = useMoney();
  const textScale = buttonTextScale(useWindowDimensions());
  const { products: count, pieces, total } = useTogether();
  const others = products.filter(
    ({ id, pricing }) => pricing.kind !== 'item' && !added.includes(id),
  );
  const note = count === 0 ? null : leftOut(others, doubtful);
  const label = count > 1 ? `Add all ${pieces}` : `Add ${pieces}`;
  const sum = money.price(total);

  return (
    <View style={styles.actions}>
      {canAddTogether(products) && note !== null && (
        <Text maxFontSizeMultiplier={1.3} style={typography.quiet}>
          {note}
        </Text>
      )}
      <View style={styles.buttons}>
        <Button
          kind="plain"
          label="Not these"
          spokenLabel="Not these products"
          maxFontSizeMultiplier={textScale}
          onPress={onDismiss}
          style={styles.dismiss}
        />
        {canAddTogether(products) && count > 0 && (
          <Button
            label={label}
            sum={sum}
            spokenLabel={`${label}, ${sum}${note === null ? '' : `. ${note}`}`}
            disabled={pieces === 0}
            maxFontSizeMultiplier={textScale}
            onPress={addAllShown}
            style={styles.main}
          />
        )}
        {doubtful === 0 && added.length === products.length && (
          <Text maxFontSizeMultiplier={textScale} style={[typography.strong, styles.done]}>
            All in the basket
          </Text>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  actions: { gap: spacing.xs, paddingHorizontal: spacing.m, paddingVertical: spacing.s },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.s,
    minHeight: 68,
  },
  dismiss: { paddingHorizontal: spacing.s },
  main: { flexGrow: 1, width: 140, minHeight: 68, paddingHorizontal: spacing.s },
  done: { flexGrow: 1, textAlign: 'center' },
});

export { ListActions };
