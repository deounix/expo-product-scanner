import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState, type FC } from 'react';

import { EntryForm, TextField, type EntryResult } from '@/components';
import { useMoney } from '@/hooks';
import { MOST_PIECES, readAmount, type MoneyFormat } from '@/shop';
import { changeQuantity, useBasketStore } from '@/store';

const resultOf = (text: string, price: number, money: MoneyFormat): EntryResult => {
  if (text === '') return { kind: 'problem', problem: 'Type how many first.' };
  const quantity = readAmount(text, 0);
  if (quantity === null) return { kind: 'problem', problem: 'Type a whole number.' };
  if (quantity === 0) return { kind: 'problem', problem: 'Type 1 or more.' };
  if (quantity > MOST_PIECES) return { kind: 'problem', problem: `${MOST_PIECES} is the most.` };
  return { kind: 'total', total: money.price(price * quantity) };
};

const ChangeQuantityScreen: FC = () => {
  const { line: id } = useLocalSearchParams<{ line: string }>();
  const line = useBasketStore(({ basket }) => basket.find((other) => other.id === id));
  const money = useMoney();
  const [text, setText] = useState<string>('');
  if (line?.kind !== 'item') return <Redirect href="/basket" />;

  return (
    <EntryForm
      title={line.name}
      result={resultOf(text, line.price, money)}
      buttonLabel="Change quantity"
      onDone={() => {
        changeQuantity(id, readAmount(text, 0) ?? line.quantity);
        router.dismissTo('/basket');
      }}
    >
      <TextField
        label="How many"
        value={text}
        onChangeText={setText}
        autoFocus
        keyboardType="number-pad"
        placeholder={String(line.quantity)}
      />
    </EntryForm>
  );
};

export { ChangeQuantityScreen as default };
