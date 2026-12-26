import { isNothingInSquare } from '../errors';

it('tells an empty square from other errors', () => {
  const refused: Error = Object.assign(new Error('nothing'), { code: 'ERR_NOTHING_IN_SQUARE' });
  expect(isNothingInSquare(refused)).toBe(true);
  expect(isNothingInSquare(Object.assign(new Error('broken'), { code: 'ERR_OTHER' }))).toBe(false);
  expect(isNothingInSquare(new Error('broken'))).toBe(false);
  expect(isNothingInSquare('ERR_NOTHING_IN_SQUARE')).toBe(false);
});
