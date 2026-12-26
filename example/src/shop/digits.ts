const ZEROS: readonly number[] = [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0x1040];

/** Invisible. Arabic and Hebrew text carries them to keep numbers and signs in order. */
const DIRECTION_MARKS: RegExp = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

const digitValue = (character: string): number | null => {
  const code = character.charCodeAt(0);
  const zero = ZEROS.find((start) => code >= start && code < start + 10);
  return zero === undefined ? null : code - zero;
};

const isDigit = (character: string): boolean => digitValue(character) !== null;

/** Digits of any script as 0 to 9. */
const withPlainDigits = (text: string): string =>
  Array.from(text, (character) => digitValue(character) ?? character).join('');

const withoutDirectionMarks = (text: string): string => text.replace(DIRECTION_MARKS, '');

/** Laid out on its own, whatever the direction of the text around it. */
const isolated = (text: string): string => `\u2068${text}\u2069`;

export { isDigit, isolated, withoutDirectionMarks, withPlainDigits };
