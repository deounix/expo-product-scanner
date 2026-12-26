import { cameraWidth } from '../cameraSize';
import {
  BASKET_BAR_HEIGHT,
  cameraHeight,
  cardPrint,
  hasRoomForPictures,
  listLayout,
  sideCamera,
} from '../tillLayout';

const GUIDE: number = 0.7;
const NO_INSETS = { top: 0, bottom: 0, right: 0 } as const;

it.each([
  ['small phone', { width: 320, height: 568, fontScale: 1 }, 0],
  ['older phone', { width: 375, height: 667, fontScale: 1 }, 0],
  ['usual phone', { width: 390, height: 844, fontScale: 1 }, 34],
  ['tall Android phone', { width: 360, height: 800, fontScale: 1 }, 24],
  ['large text', { width: 390, height: 844, fontScale: 2 }, 34],
  ['short Android phone', { width: 360, height: 640, fontScale: 1 }, 24],
  ['short Android phone with buttons', { width: 360, height: 640, fontScale: 1 }, 48],
  ['tablet', { width: 768, height: 1024, fontScale: 1 }, 20],
])('fits the whole guide and stays within 4:3 on a %s', (_, screen, inset) => {
  const height = cameraHeight(screen, inset);
  expect(height).toBeGreaterThan(screen.width * GUIDE);
  expect(height).toBeLessThanOrEqual(Math.ceil((screen.width * 4) / 3));
  expect(cameraWidth(screen.width, height)).toBe(screen.width);
});

it.each([
  ['tablet held sideways', { width: 1280, height: 800, fontScale: 1 }],
  ['small tablet held sideways', { width: 960, height: 600, fontScale: 2 }],
  ['open folding phone', { width: 840, height: 720, fontScale: 1 }],
  ['phone held sideways', { width: 873, height: 393, fontScale: 1 }],
])('puts a square with the whole guide beside the card on a %s', (_, screen) => {
  const side = sideCamera(screen) ?? 0;
  expect(side).toBeGreaterThanOrEqual(390);
  expect(side).toBeLessThanOrEqual(screen.height);
  expect(screen.width - side).toBeGreaterThanOrEqual(screen.width / 2);
  expect(cameraWidth(screen.width, side)).toBe(side);
});

it.each([
  ['small phone', { width: 320, height: 568, fontScale: 1 }, 1, true],
  ['usual phone', { width: 393, height: 851, fontScale: 1 }, 1, false],
  ['usual phone with large text', { width: 393, height: 851, fontScale: 1.3 }, 1, true],
  ['tablet', { width: 800, height: 1280, fontScale: 1 }, 2, false],
  ['tablet held sideways', { width: 1280, height: 800, fontScale: 2 }, 1, false],
] as const)('gives every product on a list enough room on a %s', (_, screen, columns, narrow) => {
  expect(listLayout(screen, NO_INSETS)).toEqual({ columns, narrow });
});

it('leaves room for one product and the button on a small phone with large text', () => {
  const screen = { width: 320, height: 568, fontScale: 2 };
  const height = cameraHeight(screen, 24);
  expect(screen.height - 24 - BASKET_BAR_HEIGHT - height).toBeGreaterThanOrEqual(265);
  expect(cameraWidth(screen.width, height)).toBe(height);
});

const MARGINS_AND_ADD_BUTTON: number = 132;

it.each([
  ['usual phone', { width: 411, height: 914, fontScale: 1 }, 24],
  ['tall Android phone', { width: 360, height: 800, fontScale: 1 }, 24],
  ['short Android phone', { width: 360, height: 640, fontScale: 1 }, 24],
  ['small phone', { width: 320, height: 568, fontScale: 1 }, 0],
])('fits a picture and a price on the card of a %s', (_, screen, inset) => {
  const panel = screen.height - inset - BASKET_BAR_HEIGHT - cameraHeight(screen, inset);
  const { picture, largestPrice } = cardPrint(screen, { ...NO_INSETS, bottom: inset });
  expect(picture + 4 + largestPrice * 0.94).toBeLessThanOrEqual(panel - MARGINS_AND_ADD_BUTTON);
});

it('does not shrink the price for large text on a phone with room for it', () => {
  const insets = { ...NO_INSETS, bottom: 24 };
  const tall = { width: 411, height: 914, fontScale: 1.3 };
  expect(cardPrint(tall, insets)).toEqual({ picture: 72, largestPrice: 116, compact: false });
  expect(cardPrint({ ...tall, width: 360, height: 640 }, insets).largestPrice).toBeLessThan(70);
});

it('leaves the pictures out of the list only with large text on a small phone', () => {
  const small = { width: 320, height: 568 };
  expect(hasRoomForPictures({ ...small, fontScale: 1 })).toBe(true);
  expect(hasRoomForPictures({ ...small, fontScale: 1.3 })).toBe(false);
  expect(hasRoomForPictures({ width: 393, height: 851, fontScale: 2 })).toBe(true);
});
