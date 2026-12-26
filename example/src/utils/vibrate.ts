import {
  impactAsync,
  ImpactFeedbackStyle,
  notificationAsync,
  NotificationFeedbackType,
} from 'expo-haptics';

const attempt = async (feedback: () => Promise<void>): Promise<void> => {
  try {
    await feedback();
  } catch (error) {
    console.warn('The phone did not vibrate', error);
  }
};

const vibrateForPhoto = (): void => {
  void attempt(() => impactAsync(ImpactFeedbackStyle.Light));
};

const vibrateForAdding = (): void => {
  void attempt(() => impactAsync(ImpactFeedbackStyle.Medium));
};

const vibrateForSale = (): void => {
  void attempt(() => notificationAsync(NotificationFeedbackType.Success));
};

export { vibrateForAdding, vibrateForPhoto, vibrateForSale };
