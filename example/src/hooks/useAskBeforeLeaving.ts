import { usePreventRemove } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

/** Asks before Back closes a screen with something on it that is not saved yet. */
const useAskBeforeLeaving = (unsaved: boolean, whatIsLost: string): void => {
  const [leaving, setLeaving] = useState<boolean>(false);
  usePreventRemove(unsaved && !leaving, ({ repeat }) => {
    Alert.alert('Leave without saving?', whatIsLost, [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: (): void => {
          setLeaving(true);
          repeat();
        },
      },
    ]);
  });
};

export { useAskBeforeLeaving };
