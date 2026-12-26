import { DIGIT_LINE_HEIGHT, LARGEST_LIST_SCALE, LARGEST_PRICE_SCALE } from '@/theme';

type Screen = Readonly<{ width: number; height: number; fontScale: number }>;
type Insets = Readonly<{ top: number; bottom: number; right: number }>;

/** Two products with their buttons, and part of a third to show that the list goes on. */
const PANEL_HEIGHT: number = 368;
const BASKET_BAR_HEIGHT: number = 76;
const TALLEST_CAMERA: number = 4 / 3;
/** The guide is 70% of the width, and its edges have to be in view. */
const SHORTEST_CAMERA: number = 0.72;
/** One product with its buttons, and the button for all. */
const LOWEST_PANEL: number = 236;
/** Text grows further than this, but then the camera would be too small to aim. */
const LARGEST_PANEL_SCALE: number = 1.15;

/** Held sideways, the camera is a square beside the panel. Null when it goes above it. */
const sideCamera = ({ width, height }: Screen): number | null =>
  width > height ? Math.round(Math.min(height, width / 2)) : null;

/** The camera keeps one height whatever the panel shows, so the preview never resizes. */
const cameraHeight = ({ width, height, fontScale }: Screen, bottomInset: number): number => {
  const panel = Math.min(PANEL_HEIGHT * Math.min(fontScale, 1.6), height * 0.47);
  const left = height - bottomInset - BASKET_BAR_HEIGHT - panel;
  const forWholeWidth = width * SHORTEST_CAMERA;
  const most = left + panel - LOWEST_PANEL * Math.min(fontScale, LARGEST_PANEL_SCALE);
  // Without room for that, or on an almost square screen, it is a smaller one with the whole guide.
  const least = forWholeWidth > height / 2 ? 0 : Math.min(forWholeWidth, most);
  return Math.round(Math.min(Math.max(left, least), width * TALLEST_CAMERA));
};

/** Margins, padding, the gap and the Add button. */
const CARD_FRAME: number = 132;
/** Two lines of a product name. */
const NAME_HEIGHT: number = 60;
const SMALLEST_PRICE: number = 50;
const LARGEST_PRICE: number = 116;

type CardPrint = Readonly<{
  picture: number;
  largestPrice: number;
  /** Whether it needs smaller margins to fit. */
  compact: boolean;
}>;

/** How large the picture and the price on a card can be without scrolling. */
const cardPrint = (screen: Screen, { top, bottom }: Insets): CardPrint => {
  const { height, fontScale } = screen;
  const bar = Math.max(BASKET_BAR_HEIGHT, 24 + 50 * Math.min(fontScale, 1.4));
  const above = sideCamera(screen) === null ? cameraHeight(screen, bottom) : top;
  const print = height - bottom - bar - above - CARD_FRAME;
  const picture = print < 160 ? 56 : 72;
  const forPrice = print - Math.max(picture, NAME_HEIGHT * Math.min(fontScale, 1.5)) - 4;
  const largest = Math.floor(
    forPrice / (DIGIT_LINE_HEIGHT * Math.min(fontScale, LARGEST_PRICE_SCALE)),
  );
  return {
    picture,
    compact: print < 120,
    largestPrice: Math.min(Math.max(largest, SMALLEST_PRICE), LARGEST_PRICE),
  };
};

/** Room for the picture, the number, and "Add 2" with an amount beside each other. */
const WIDEST_CARD_ROW: number = 380;

type ListLayout = Readonly<{
  columns: 1 | 2;
  /** Whether the buttons of a product need the whole width. */
  narrow: boolean;
}>;

const listLayout = (screen: Screen, { right }: Insets): ListLayout => {
  const panel = screen.width - (sideCamera(screen) ?? 0) - right;
  const forOne = WIDEST_CARD_ROW * Math.min(screen.fontScale, LARGEST_LIST_SCALE);
  const columns = panel >= 2 * forOne ? 2 : 1;
  return { columns, narrow: panel / columns < forOne };
};

/** As far as the main buttons follow the text size. On a small phone they would push the products out. */
const buttonTextScale = ({ width }: Screen): number => (width < 360 ? 1.15 : LARGEST_LIST_SCALE);

/** With large text on a small phone, they would push the number and Add out of view. */
const hasRoomForPictures = (screen: Screen): boolean =>
  screen.width >= 360 || screen.fontScale <= buttonTextScale(screen);

export {
  BASKET_BAR_HEIGHT,
  buttonTextScale,
  cameraHeight,
  cardPrint,
  hasRoomForPictures,
  listLayout,
  sideCamera,
};
