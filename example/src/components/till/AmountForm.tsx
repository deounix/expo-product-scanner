import { useState, type FC, type ReactNode } from 'react';

import { useMoney } from '@/hooks';
import { type MoneyFormat } from '@/shop';
import { priceProblem } from '@/utils';

import { EntryForm, type EntryResult } from '../EntryForm';
import { AmountField } from '../money/AmountField';

interface AmountFormProps {
  readonly title: string;
  readonly onDone: (amount: number) => void;
  /** Goes below the amount. */
  readonly children?: ReactNode;
}

const resultOf = (text: string, amount: number | null, money: MoneyFormat): EntryResult => {
  if (text === '') return { kind: 'problem', problem: 'Type the price first.' };
  if (amount === null) return { kind: 'problem', problem: `Type it like ${money.typed(1250)}` };
  const problem = priceProblem(amount, money);
  return problem === null
    ? { kind: 'total', total: money.price(amount) }
    : { kind: 'problem', problem };
};

const AmountForm: FC<AmountFormProps> = ({ title, onDone, children }) => {
  const money = useMoney();
  const [text, setText] = useState<string>('');
  const amount = money.read(text);

  return (
    <EntryForm
      title={title}
      result={resultOf(text, amount, money)}
      buttonLabel="Add"
      onDone={() => {
        if (amount !== null) onDone(amount);
      }}
    >
      <AmountField label="Price" text={text} onChangeText={setText} autoFocus />
      {children}
    </EntryForm>
  );
};

export { AmountForm };
