export const toJson = (value: unknown): string =>
  // oxlint-disable-next-line effecttsgo/global-json -- test values are plain data with no cycles or BigInts, so stringify cannot throw
  JSON.stringify(value);
