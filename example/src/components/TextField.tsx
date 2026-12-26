import { type FC, type ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { colors, spacing, TOUCH_TARGET, typography } from '@/theme';

interface TextFieldProps extends Omit<TextInputProps, 'style' | 'accessibilityLabel' | 'children'> {
  readonly label: string;
  readonly children?: ReactNode;
}

/** Children sit at the end of the field, for example a currency. */
const TextField: FC<TextFieldProps> = ({ label, children, ...input }) => {
  return (
    <View style={styles.field}>
      <Text accessibilityElementsHidden importantForAccessibility="no" style={typography.quiet}>
        {label}
      </Text>
      <View style={styles.box}>
        <TextInput
          placeholderTextColor={colors.softInk}
          {...input}
          accessibilityLabel={label}
          selectionColor={colors.ink}
          style={[typography.action, styles.input]}
        />
        {children}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: TOUCH_TARGET,
    gap: spacing.s,
    borderBottomWidth: 2,
    borderColor: colors.ink,
  },
  // A fixed line height pushes the text off centre in an iOS field.
  input: { flex: 1, minHeight: TOUCH_TARGET, paddingHorizontal: 0, lineHeight: undefined },
});

export { TextField };
