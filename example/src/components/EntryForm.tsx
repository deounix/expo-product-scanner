import { Stack } from 'expo-router';
import { type FC, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { useAnnouncement } from '@/hooks';
import { spacing, typography } from '@/theme';

import { Button } from './Button';
import { Footer } from './Footer';
import { KeyboardScreen } from './KeyboardScreen';
import { SumLine } from './SumLine';

/** Either what this will cost, or why it cannot be added yet. */
type EntryResult =
  Readonly<{ kind: 'total'; total: string }> | Readonly<{ kind: 'problem'; problem: string }>;

/** Larger, and a small phone has no room left for the fields. */
const LARGEST: number = 1.4;

interface EntryFormProps {
  readonly title: string;
  readonly result: EntryResult;
  readonly buttonLabel: string;
  readonly onDone: () => void;
  /** The fields. */
  readonly children: ReactNode;
}

/** A screen with the number pad open. The total and the button stay above it. */
const EntryForm: FC<EntryFormProps> = ({ title, result, buttonLabel, onDone, children }) => {
  const outcome = result.kind === 'total' ? `Total ${result.total}` : result.problem;
  useAnnouncement(outcome);

  return (
    <KeyboardScreen>
      <Stack.Screen options={{ title }} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>
        {children}
      </ScrollView>
      <Footer>
        {result.kind === 'total' ? (
          <SumLine label="Total" sum={result.total} maxFontSizeMultiplier={LARGEST} />
        ) : (
          <Text maxFontSizeMultiplier={LARGEST} style={typography.strong}>
            {result.problem}
          </Text>
        )}
        <Button
          label={buttonLabel}
          spokenLabel={`${buttonLabel}. ${outcome}`}
          disabled={result.kind === 'problem'}
          onPress={onDone}
        />
      </Footer>
    </KeyboardScreen>
  );
};

const styles = StyleSheet.create({
  fields: { padding: spacing.l, gap: spacing.l },
});

export { EntryForm, type EntryResult };
