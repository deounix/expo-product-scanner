/** Whether `takePhoto` or `describeViews` rejected because nothing was in the square. */
const isNothingInSquare = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'ERR_NOTHING_IN_SQUARE';

export { isNothingInSquare };
