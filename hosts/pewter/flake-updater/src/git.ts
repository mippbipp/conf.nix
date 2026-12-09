import { Context, Effect, Schema } from "effect";

import { parseLock } from "./lock.ts";

export class GitError extends Schema.TaggedError<
  GitError,
  { readonly brand: unique symbol }
>()("GitError", { cause: Schema.Defect(), message: Schema.String }) {}

export interface SyncOutcome {
  readonly dropped: ReadonlyArray<string>;
  readonly mode: "fresh" | "continued" | "reset";
}

export interface BranchCommit {
  readonly message: string;
  readonly sha: string;
}

export interface ImportedTree {
  readonly files: ReadonlyArray<string>;
  readonly gitlinks: ReadonlyArray<string>;
  readonly tree: string;
}

export const mainRef = "origin/main";

export class Git extends Context.Service<
  Git,
  {
    readonly branchCommits: Effect.Effect<
      ReadonlyArray<BranchCommit>,
      GitError
    >;
    readonly changedFromMain: Effect.Effect<ReadonlyArray<string>, GitError>;
    readonly commitLock: (message: string) => Effect.Effect<boolean, GitError>;
    readonly commitTree: (
      tree: string,
      message: string
    ) => Effect.Effect<string, GitError>;
    readonly exportTree: (dir: string) => Effect.Effect<void, GitError>;
    readonly head: Effect.Effect<string, GitError>;
    readonly importTree: (
      dir: string,
      lock: string
    ) => Effect.Effect<ImportedTree, GitError>;
    readonly prepare: Effect.Effect<void, GitError>;
    readonly push: (replace: boolean) => Effect.Effect<void, GitError>;
    readonly readLock: (rev: string) => Effect.Effect<string, GitError>;
    readonly sync: (
      continuing: boolean
    ) => Effect.Effect<SyncOutcome, GitError>;
  }
>()("flake-updater/git") {}

export const readFlakeLock = Effect.fn("Git.readFlakeLock")(function* (
  rev: string
) {
  const git = yield* Git;

  const raw = yield* git.readLock(rev);

  return yield* parseLock(raw);
});
