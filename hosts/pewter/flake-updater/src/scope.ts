import { Array as Arr, String as Str } from "effect";

import blockedPaths from "../blocked-paths.json" with { type: "json" };

const { files, prefixes, substrings } = blockedPaths;

export const isBlocked = (path: string): boolean =>
  Arr.contains(files, path) ||
  Arr.some(prefixes, (prefix) => Str.startsWith(prefix)(path)) ||
  Arr.some(substrings, (substring) => Str.includes(substring)(path));

export const blockedEntries: ReadonlyArray<string> = [
  ...prefixes,
  ...files,
  ...substrings,
];

export const blockedGlobs: ReadonlyArray<string> = [
  ...Arr.map(prefixes, (prefix) => `${prefix}*`),
  ...files,
  ...Arr.map(substrings, (substring) => `*${substring}*`),
];
