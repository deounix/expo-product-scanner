import { readCameraError, readFraming, readSighting } from '../nativeEvents';
import { type Candidate, type SeenProduct } from '../types';

const NOTHING_ELSE = { code: null, hint: null, choices: [], products: [], doubtful: [] };
const milk: SeenProduct = { productId: 'milk', score: 0.9, count: 2 };
const tea: Candidate = { productId: 'tea', score: 0.6 };

describe('a sighting', () => {
  it('keeps only what belongs to its kind', () => {
    expect(readSighting({ ...NOTHING_ELSE, kind: 'barcode', code: '73513537' })).toEqual({
      kind: 'barcode',
      code: '73513537',
    });
    expect(
      readSighting({ ...NOTHING_ELSE, kind: 'sure', products: [milk], doubtful: [[tea]] }),
    ).toEqual({ kind: 'sure', products: [milk], doubtful: [[tea]] });
    expect(readSighting({ ...NOTHING_ELSE, kind: 'guess', choices: [tea] })).toEqual({
      kind: 'guess',
      choices: [tea],
    });
    expect(readSighting({ ...NOTHING_ELSE, kind: 'empty', hint: 'tooDark' })).toEqual({
      kind: 'empty',
      hint: 'tooDark',
    });
  });

  it('may come without a hint', () => {
    expect(readSighting({ kind: 'unknown' })).toEqual({ kind: 'unknown', hint: null });
  });

  it.each([
    null,
    'sure',
    {},
    { kind: 'other' },
    { ...NOTHING_ELSE, kind: 'barcode' },
    { ...NOTHING_ELSE, kind: 'sure', products: [tea] },
    { ...NOTHING_ELSE, kind: 'unsure', choices: [{ productId: 1, score: 0.5 }] },
  ])('is left out when it cannot be read: %j', (event) => {
    expect(readSighting(event)).toBeNull();
  });
});

it('reads what would be on a photo', () => {
  expect(readFraming({ framing: 'oneThing' })).toBe('oneThing');
  expect(readFraming({ framing: 'other' })).toBeNull();
});

it('reads why the camera stopped', () => {
  expect(readCameraError({ message: 'In use' })).toBe('In use');
  expect(readCameraError({})).toBe('The camera stopped');
});
