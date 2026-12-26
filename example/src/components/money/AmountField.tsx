import { type FC } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useMoney } from '@/hooks';
import { colors, spacing, typography } from '@/theme';

import { TextField } from '../TextField';

interface AmountFieldProps {
  readonly label: string;
  readonly text: string;
  readonly onChangeText: (text: string) => void;
  readonly autoFocus?: boolean;
}

/** Shows exactly what was typed. Reformatting on every key would swallow the decimal point. */
const AmountField: FC<AmountFieldProps> = ({ label, text, onChangeText, autoFocus = false }) => {
  const money = useMoney();
  const { before, after } = money.parts(0);
  const unreadable = text !== '' && money.read(text) === null;

  return (
    <View style={styles.field}>
      <TextField
        label={label}
        value={text}
        onChangeText={onChangeText}
        autoFocus={autoFocus}
        keyboardType="decimal-pad"
        placeholder={money.typed(0)}
      >
        <Text style={typography.action}>{before === '' ? after : before}</Text>
      </TextField>
      {unreadable && (
        <Text style={[typography.quiet, styles.unreadable]}>Type it like {money.typed(1250)}</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  unreadable: { color: colors.removal },
});

export { AmountField };
