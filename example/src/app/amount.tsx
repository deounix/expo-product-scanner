import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useState, type FC } from 'react';

import { AmountForm, TextField } from '@/components';
import { sell } from '@/store';

const UNNAMED: string = 'Other item';

/** For something that is not in the product list. */
const AmountScreen: FC = () => {
  const [id] = useState<string>(() => randomUUID());
  const [name, setName] = useState<string>('');

  const add = (amount: number): void => {
    const typed = name.trim();
    sell({ kind: 'typed', id, productId: null, name: typed === '' ? UNNAMED : typed, amount });
    router.dismissTo('/');
  };

  return (
    <AmountForm title="Type an amount" onDone={add}>
      <TextField
        label="Name, if you like"
        value={name}
        onChangeText={setName}
        placeholder={UNNAMED}
        autoCapitalize="sentences"
        maxLength={120}
      />
    </AmountForm>
  );
};

export { AmountScreen as default };
