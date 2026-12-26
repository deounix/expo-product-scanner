import { useState, type FC } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { useMoney, useWeightFormat } from '@/hooks';
import {
  isUnusual,
  meantAsSmaller,
  readWeight,
  weightTotal,
  type EnteredWeight,
  type MoneyFormat,
  type WeightFormat,
  type WeightUnit,
} from '@/shop';
import { colors, spacing, typography } from '@/theme';

import { EntryForm, type EntryResult } from '../EntryForm';
import { TextField } from '../TextField';

interface WeightFormProps {
  readonly name: string;
  /** For one kilogram or pound. */
  readonly price: number;
  readonly unit: WeightUnit;
  /** Stands until something is typed. */
  readonly startWeight: number;
  readonly buttonLabel: string;
  readonly onDone: (weight: number) => void;
}

const resultOf = (
  entered: EnteredWeight,
  price: number,
  money: MoneyFormat,
  weights: WeightFormat,
): EntryResult => {
  switch (entered.kind) {
    case 'weight': {
      const total = weightTotal(price, entered.weight);
      return total === 0
        ? { kind: 'problem', problem: 'So little of it costs nothing. Check the weight.' }
        : { kind: 'total', total: money.price(total) };
    }
    case 'missing':
      return { kind: 'problem', problem: 'Type the weight first.' };
    case 'zero':
      return { kind: 'problem', problem: 'The weight can’t be zero.' };
    case 'unreadable':
      return { kind: 'problem', problem: `Type it like ${weights.typed(350)}` };
    case 'tooHeavy':
      return {
        kind: 'problem',
        problem: `That is too heavy. Type ${weights.small(350)} as ${weights.typed(350)}.`,
      };
  }
};

const askAgain = (
  weight: number,
  meant: number | null,
  weights: WeightFormat,
  onSure: () => void,
): void => {
  Alert.alert(
    `Really ${weights.full(weight)}?`,
    meant === null
      ? 'That is a lot for one weighing.'
      : `If the scale showed ${weights.small(meant)}, type ${weights.typed(meant)}.`,
    [
      { text: 'Change it', style: 'cancel' },
      { text: `Yes, ${weights.full(weight)}`, onPress: onSure },
    ],
  );
};

const WeightForm: FC<WeightFormProps> = ({
  name,
  price,
  unit,
  startWeight,
  buttonLabel,
  onDone,
}) => {
  const money = useMoney();
  const weights = useWeightFormat(unit);
  // Selecting the text instead does not work: iOS ignores selectTextOnFocus on a field with
  // autoFocus, and a 3 typed after the 1 would sell 13 kg.
  const [typed, setTyped] = useState<string | null>(null);
  const entered: EnteredWeight =
    typed === null ? { kind: 'weight', weight: startWeight } : readWeight(typed);

  const finish = (): void => {
    if (entered.kind !== 'weight') return;
    const { weight } = entered;
    if (isUnusual(unit, weight)) {
      askAgain(weight, meantAsSmaller(unit, weight), weights, () => onDone(weight));
      return;
    }
    onDone(weight);
  };

  return (
    <EntryForm
      title={name}
      result={resultOf(entered, price, money, weights)}
      buttonLabel={buttonLabel}
      onDone={finish}
    >
      <View style={styles.weight}>
        <TextField
          label="Weight on the scale"
          value={typed ?? ''}
          onChangeText={setTyped}
          autoFocus
          keyboardType="decimal-pad"
          placeholder={weights.typed(typed === null ? startWeight : 0)}
          placeholderTextColor={typed === null ? colors.ink : colors.softInk}
        >
          <Text style={typography.action}>{unit}</Text>
        </TextField>
        <View style={styles.about}>
          <Text style={typography.quiet}>
            {entered.kind === 'weight' ? weights.small(entered.weight) : ''}
          </Text>
          <Text style={typography.quiet}>
            {money.price(price)} per {unit}
          </Text>
        </View>
      </View>
    </EntryForm>
  );
};

const styles = StyleSheet.create({
  weight: { gap: spacing.xs },
  about: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
});

export { WeightForm };
