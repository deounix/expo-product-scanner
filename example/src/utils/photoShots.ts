import { PHOTOS_NEEDED } from '@/shop';

const MOST_PHOTOS: number = 10;

const FURTHER_AWAY: string = 'Now the front from further away, so that it fills half the square.';

const FIRST_SHOTS: readonly string[] = [
  'Start with the front. Hold it close enough to fill the square.',
  'Now the back.',
  FURTHER_AWAY,
  'The front again, turned a little to one side.',
  'Hold it up somewhere else, with something different behind it.',
];

/** The app does not store which side an earlier photo shows, but the owner can see it. */
const MORE_SHOTS: readonly string[] = [
  'Add the front if it isn’t below yet, or else the back.',
  FURTHER_AWAY,
];

/** What helps the camera most next. `kept` are photos from an earlier lesson. */
const nextShot = (kept: number, taken: number): string => {
  if (kept + taken >= MOST_PHOTOS) {
    return `Till keeps ${MOST_PHOTOS} photos at most. To take another, remove one below first.`;
  }
  if (kept > 0) return MORE_SHOTS[taken] ?? 'Add a side that isn’t below yet.';
  return FIRST_SHOTS[taken] ?? 'That’s enough photos. Add more if it looks like another product.';
};

const photoCount = (count: number): string => {
  if (count === 0) return `${PHOTOS_NEEDED} photos needed`;
  return `${count === 1 ? '1 photo' : `${count} photos`}. Tap one to remove it.`;
};

export { MOST_PHOTOS, nextShot, photoCount };
