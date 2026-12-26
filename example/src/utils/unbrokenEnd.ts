/** Keeps "125 g" together, so that no letter ends up alone on the last line of a long name. */
const unbrokenEnd = (name: string): string => name.replace(/ (\S{1,2})$/, '\u00a0$1');

export { unbrokenEnd };
