import { useWindowDimensions } from 'react-native';

const TALLEST_SHARE: number = 0.48;

/** Square, unless that leaves too little room for the buttons below. */
const useTeachingCameraHeight = (): number => {
  const { width, height } = useWindowDimensions();
  return Math.min(width, height * TALLEST_SHARE);
};

export { useTeachingCameraHeight };
