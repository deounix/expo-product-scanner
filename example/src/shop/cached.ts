/** Creating an Intl formatter costs milliseconds on a slow phone, so each is made once. */
const cached = <Value>(values: Map<string, Value>, key: string, make: () => Value): Value => {
  const known = values.get(key);
  if (known !== undefined) return known;
  const created = make();
  values.set(key, created);
  return created;
};

export { cached };
