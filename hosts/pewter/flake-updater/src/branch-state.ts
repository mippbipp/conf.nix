import { Array as Arr, Option, String as Str } from "effect";

import type { BranchCommit } from "./git.ts";
import type { Issue } from "./github.ts";
import { changedInputs, entryFingerprint, sameRevision } from "./lock.ts";
import type { FlakeLock, InputChange } from "./lock.ts";

export interface FixerTrailers {
  readonly reverted: ReadonlyArray<string>;
  readonly reviewRequired: boolean;
  readonly round: string;
  readonly session: string;
}

export interface FixerCommitMessage {
  readonly subject: string;
  readonly trailers: FixerTrailers;
}

const prefix = "Flake-Fixer-";

const maxSubject = 72;

export const formatFixerCommit = (
  summary: string,
  trailers: FixerTrailers
): string => {
  const lines = Str.split(Str.trim(summary), "\n");
  const first = lines[0] ?? "";

  const subject =
    first.length > maxSubject
      ? `${Str.slice(0, maxSubject - 1)(first)}…`
      : first;

  const rest = Str.trim(Arr.join(Arr.drop(lines, 1), "\n"));
  const body = first === subject ? rest : Str.trim(`${first}\n${rest}`);

  return Arr.join(
    [
      `flake-fixer: ${subject}`,
      "",
      ...(body === "" ? [] : [body, ""]),
      `${prefix}Round: ${trailers.round}`,
      `${prefix}Session: ${trailers.session}`,
      `${prefix}Review: ${trailers.reviewRequired ? "required" : "none"}`,
      ...(Arr.isReadonlyArrayNonEmpty(trailers.reverted)
        ? [`${prefix}Reverted: ${Arr.join(trailers.reverted, ", ")}`]
        : []),
    ],
    "\n"
  );
};

const trailerPattern = /^Flake-Fixer-(?<key>\w+): ?(?<value>.*)$/u;

export const parseFixerCommit = (
  message: string
): Option.Option<FixerCommitMessage> => {
  const lines = Str.split(message, "\n");
  const trailers = new Map<string, string>();

  for (const line of lines) {
    const match = trailerPattern.exec(line);

    if (match?.groups !== undefined) {
      trailers.set(match.groups.key ?? "", match.groups.value ?? "");
    }
  }

  const round = trailers.get("Round");

  if (round === undefined) {
    return Option.none();
  }

  const revertedList = Str.split(trailers.get("Reverted") ?? "", ",");
  const reverted = Arr.filter(Arr.map(revertedList, Str.trim), Str.isNonEmpty);

  return Option.some({
    subject: Str.replace("flake-fixer: ", "")(lines[0] ?? ""),
    trailers: {
      reverted,
      reviewRequired: trailers.get("Review") === "required",
      round,
      session: trailers.get("Session") ?? "",
    },
  });
};

export const heldBackTitle = (input: string) =>
  `flake-update: ${input} held back`;

const heldBackPattern = /^flake-update: (?<input>\S+) held back$/u;

const markerPattern = /<!-- flake-update main-entry=(?<entry>\S+) -->/u;

export const heldBackMarker = (main: FlakeLock, input: string): string =>
  `<!-- flake-update main-entry=${entryFingerprint(main, input)} -->`;

export interface Branch {
  readonly commits: ReadonlyArray<BranchCommit>;
  readonly head: FlakeLock;
  readonly issues: ReadonlyArray<Issue>;
  readonly main: FlakeLock;
}

export interface HeldBack {
  readonly input: string;
  readonly issue: Option.Option<string>;
  readonly reason: string;
}

export interface LandedIssue {
  readonly input: string;
  readonly issue: Issue;
}

export interface BranchState {
  readonly fixerCommits: ReadonlyArray<FixerCommitMessage>;
  readonly heldBack: ReadonlyArray<HeldBack>;
  readonly landed: ReadonlyArray<LandedIssue>;
  readonly needsReview: boolean;
  readonly updated: ReadonlyArray<InputChange>;
}

const landedIssue = (main: FlakeLock, issue: Issue) => {
  const input = heldBackPattern.exec(issue.title)?.groups?.input;
  const entry = markerPattern.exec(issue.body)?.groups?.entry;

  return input === undefined ||
    entry === undefined ||
    entry === entryFingerprint(main, input)
    ? []
    : [{ input, issue }];
};

export const landedIssues = (
  main: FlakeLock,
  issues: ReadonlyArray<Issue>
): ReadonlyArray<LandedIssue> =>
  Arr.flatMap(issues, (issue) => landedIssue(main, issue));

const heldBackInputs = (
  branch: Branch,
  fixerCommits: ReadonlyArray<FixerCommitMessage>
) => {
  const heldBack = new Map<string, HeldBack>();

  const issueUrl = (input: string) =>
    Option.map(
      Arr.findFirst(
        branch.issues,
        (issue) => issue.title === heldBackTitle(input)
      ),
      (issue) => issue.url
    );

  for (const commit of fixerCommits) {
    for (const input of commit.trailers.reverted) {
      if (sameRevision(branch.head, branch.main, input)) {
        heldBack.set(input, {
          input,
          issue: issueUrl(input),
          reason: commit.subject,
        });
      }
    }
  }

  return [...heldBack.values()];
};

export const deriveBranchState = (branch: Branch): BranchState => {
  const fixerCommits = Arr.flatMap(branch.commits, (commit) =>
    Option.toArray(parseFixerCommit(commit.message))
  );

  return {
    fixerCommits,
    heldBack: heldBackInputs(branch, fixerCommits),
    landed: landedIssues(branch.main, branch.issues),
    needsReview: Arr.some(
      fixerCommits,
      (commit) => commit.trailers.reviewRequired
    ),
    updated: changedInputs(branch.main, branch.head),
  };
};
