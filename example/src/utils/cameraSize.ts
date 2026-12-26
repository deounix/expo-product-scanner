import { GUIDE_SHARE } from 'expo-product-scanner';

/**
 * The full width, unless the guide would then be higher than the picture. A square shows all of it
 * whichever way the phone or tablet is held.
 */
const cameraWidth = (screenWidth: number, height: number): number =>
  height < screenWidth * GUIDE_SHARE ? height : screenWidth;

/** From the top of the picture down to the guide. */
const roomAboveGuide = (screenWidth: number, height: number): number =>
  (height - cameraWidth(screenWidth, height) * GUIDE_SHARE) / 2;

export { cameraWidth, roomAboveGuide };
