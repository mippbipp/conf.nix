/* oxlint-disable effecttsgo/node-builtin-import, node/no-sync -- the plugin checks the folder with node:fs, so the tests make real ones */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect } from "effect";

export const missingFolder = () =>
  path.join(tmpdir(), "mippmap-does-not-exist");

export const throwawayFolder = <A, E, R>(
  use: (directory: string) => Effect.Effect<A, E, R>
) =>
  Effect.acquireUseRelease(
    Effect.sync(() => mkdtempSync(path.join(tmpdir(), "mippmap-"))),
    use,
    (directory) =>
      Effect.sync(() => rmSync(directory, { force: true, recursive: true }))
  );
