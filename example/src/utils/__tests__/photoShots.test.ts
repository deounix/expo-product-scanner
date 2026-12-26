import { PHOTOS_NEEDED } from '@/shop';

import { MOST_PHOTOS, nextShot, photoCount } from '../photoShots';

it('asks for the front, then the back, then the front from further away', () => {
  expect(nextShot(0, 0)).toContain('front');
  expect(nextShot(0, 1)).toContain('back');
  expect(nextShot(0, 2)).toContain('further away');
});

it('asks for something else each time until there are enough', () => {
  const shots = Array.from({ length: PHOTOS_NEEDED + 1 }, (_, taken) => nextShot(0, taken));
  expect(new Set(shots).size).toBe(PHOTOS_NEEDED + 1);
});

it('asks for what the photos from before may not show', () => {
  expect(nextShot(5, 0)).toMatch(/front.*back/);
  expect(nextShot(5, 1)).toContain('further away');
  expect(nextShot(5, 2)).toBe(nextShot(5, 3));
});

it('counts old and new photos together, and says what to do when there are ten', () => {
  const full = nextShot(0, MOST_PHOTOS);
  expect(full).toContain('remove one');
  expect(nextShot(MOST_PHOTOS, 0)).toBe(full);
  expect(nextShot(6, 4)).toBe(full);
  expect(nextShot(6, 3)).not.toBe(full);
});

it('counts the photos', () => {
  expect(photoCount(0)).toBe('5 photos needed');
  expect(photoCount(1)).toBe('1 photo. Tap one to remove it.');
  expect(photoCount(7)).toBe('7 photos. Tap one to remove it.');
});
