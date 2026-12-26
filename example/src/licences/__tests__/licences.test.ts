import { readFileSync } from 'node:fs';

import { IMAGE_MODEL_LICENCES } from '../imageModel';
import { MATCHER_LICENCES } from '../matcher';

it.each([
  ['image-model.txt', IMAGE_MODEL_LICENCES],
  ['matcher.txt', MATCHER_LICENCES],
])('shows the text of %s', (file, shown) => {
  expect(shown).toBe(readFileSync(`../licences/${file}`, 'utf8'));
});
