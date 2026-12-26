import { router, Stack } from 'expo-router';
import { useState, type FC, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmountField, Button, Footer, KeyboardScreen, SumLine } from '@/components';
import { useAnnouncement, useMoney } from '@/hooks';
import { basketTotal, countCash, likelyCash, type CashCount } from '@/shop';
import { clearForNextCustomer, payCash, useBasketStore } from '@/store';
import { colors, spacing, typography } from '@/theme';
import { vibrateForSale } from '@/utils';

const NOT_SAVED: string = 'The sale wasn’t saved. The basket is still here, try again.';

type Payment =
  | Readonly<{ step: 'counting' }>
  | Readonly<{ step: 'saving' }>
  | Readonly<{ step: 'failed' }>
  | Readonly<{ step: 'paid'; change: number }>;

interface CashDeskProps {
  readonly total: number;
  readonly receivedText: string;
  readonly onReceivedText: (text: string) => void;
  readonly children: ReactNode;
}

const CashDesk: FC<CashDeskProps> = ({ total, receivedText, onReceivedText, children }) => {
  const money = useMoney();

  return (
    <KeyboardScreen>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View accessible>
          <Text style={typography.body}>To pay</Text>
          <Text style={[typography.sum, styles.large]}>{money.price(total)}</Text>
        </View>
        <AmountField
          label="Cash from the customer"
          text={receivedText}
          onChangeText={onReceivedText}
        />
        <View style={styles.amounts}>
          <Button kind="outline" label="Exact" onPress={() => onReceivedText(money.typed(total))} />
          {likelyCash(total).map((amount) => (
            <Button
              key={amount}
              kind="outline"
              label={money.price(amount)}
              onPress={() => onReceivedText(money.typed(amount))}
            />
          ))}
        </View>
      </ScrollView>
      <Footer>{children}</Footer>
    </KeyboardScreen>
  );
};

interface CashResultProps {
  readonly cash: CashCount;
  readonly received: number;
}

const CashResult: FC<CashResultProps> = ({ cash, received }) => {
  const money = useMoney();
  const counted =
    cash.kind === 'short'
      ? `${money.price(cash.missing)} still missing`
      : `Change ${money.price(cash.change)}`;
  useAnnouncement(received === 0 ? null : counted);
  if (received === 0) return null;
  switch (cash.kind) {
    case 'short':
      return <Text style={typography.heading}>{counted}</Text>;
    case 'enough':
      return <SumLine label="Change" sum={money.price(cash.change)} sumStyle={styles.change} />;
  }
};

interface PaidProps {
  readonly change: number;
}

const Paid: FC<PaidProps> = ({ change }) => {
  const money = useMoney();
  const { bottom } = useSafeAreaInsets();
  useAnnouncement(change === 0 ? 'No change to give' : `Give change, ${money.price(change)}`);
  return (
    <View style={[styles.paid, { paddingBottom: bottom + spacing.l }]}>
      <Stack.Screen
        options={{
          title: 'Paid',
          headerBackVisible: false,
          gestureEnabled: false,
        }}
      />
      <View accessible>
        <Text style={typography.heading}>{change === 0 ? 'No change to give' : 'Give change'}</Text>
        {change > 0 && (
          <Text
            adjustsFontSizeToFit
            numberOfLines={1}
            style={[typography.sum, styles.huge, styles.change]}
          >
            {money.price(change)}
          </Text>
        )}
      </View>
      <Button
        label="Next customer"
        onPress={() => {
          clearForNextCustomer();
          router.dismissTo('/');
        }}
      />
    </View>
  );
};

const PaymentScreen: FC = () => {
  const total = useBasketStore(({ basket }) => basketTotal(basket));
  const money = useMoney();
  const [receivedText, setReceivedText] = useState<string>('');
  const received = money.read(receivedText) ?? 0;
  const [payment, setPayment] = useState<Payment>({ step: 'counting' });
  const cash = countCash(total, received);
  useAnnouncement(payment.step === 'failed' ? NOT_SAVED : null);

  const pay = async (change: number): Promise<void> => {
    setPayment({ step: 'saving' });
    try {
      await payCash(received);
      setPayment({ step: 'paid', change });
      vibrateForSale();
    } catch (error) {
      console.error('Saving a sale failed', error);
      setPayment({ step: 'failed' });
    }
  };

  if (payment.step === 'paid') return <Paid change={payment.change} />;

  return (
    <CashDesk total={total} receivedText={receivedText} onReceivedText={setReceivedText}>
      <CashResult cash={cash} received={received} />
      {payment.step === 'failed' && (
        <Text style={[typography.strong, styles.failed]}>{NOT_SAVED}</Text>
      )}
      <Button
        kind="paid"
        label="Paid"
        disabled={total === 0 || cash.kind === 'short' || payment.step === 'saving'}
        onPress={() => {
          if (cash.kind === 'enough') void pay(cash.change);
        }}
      />
    </CashDesk>
  );
};

const styles = StyleSheet.create({
  content: { padding: spacing.l, gap: spacing.xl },
  large: { fontSize: 56, lineHeight: 70 },
  huge: { fontSize: 88, lineHeight: 110 },
  amounts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s },
  change: { color: colors.paid },
  failed: { color: colors.removal },
  paid: { flex: 1, justifyContent: 'space-between', padding: spacing.l },
});

export { PaymentScreen as default };
