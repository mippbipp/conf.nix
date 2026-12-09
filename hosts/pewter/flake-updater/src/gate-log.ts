import { Array as Arr, Option, Order, String as Str } from "effect";

import type { FailedCheck } from "./gate.ts";

const maxBlockLines = 120;

const maxExcerptChars = 16_000;

const linePattern = /^(?<job>[^\t]*)\t[^\t]*\t\S+ ?(?<text>.*)$/u;

const hostGroup = /^##\[group\]build (?<host>\S+)$/u;

const storeHash = /\/nix\/store\/[0-9a-z]{32}-/gu;

export interface FailureExcerpt {
  readonly hosts: ReadonlyArray<string>;
  readonly text: string;
}

interface Block {
  readonly host: Option.Option<string>;
  readonly job: string;
  readonly lines: Array<string>;
}

interface LogLine {
  readonly job: string;
  readonly text: string;
}

const parseLine = (raw: string): LogLine => {
  const match = linePattern.exec(raw);

  return {
    job: match?.groups?.job ?? "",
    text: match?.groups?.text ?? raw,
  };
};

// Nix indents every continuation line of an error, so a block runs until the
// next unindented line.
const continues = (block: Block, line: LogLine) =>
  block.job === line.job &&
  block.lines.length < maxBlockLines &&
  (line.text === "" || /^\s/u.test(line.text));

const collectBlocks = (log: string): ReadonlyArray<Block> => {
  const blocks: Array<Block> = [];
  const groups = new Map<string, Option.Option<string>>();
  let open = Option.none<Block>();

  for (const line of Arr.map(Str.split(log, "\n"), parseLine)) {
    if (Option.isSome(open) && continues(open.value, line)) {
      open.value.lines.push(line.text);
    } else {
      open = Option.none();

      if (Str.startsWith("##[group]")(line.text)) {
        groups.set(
          line.job,
          Option.fromNullishOr(hostGroup.exec(line.text)?.groups?.host)
        );
      } else if (Str.startsWith("##[endgroup]")(line.text)) {
        groups.set(line.job, Option.none());
      } else if (Str.startsWith("error:")(line.text)) {
        const block: Block = {
          host: groups.get(line.job) ?? Option.none(),
          job: line.job,
          lines: [line.text],
        };

        blocks.push(block);
        open = Option.some(block);
      }
    }
  }

  return blocks;
};

interface Distinct {
  readonly error: string;
  readonly hosts: Set<string>;
  readonly job: string;
}

export const trimGateLog = (log: string): FailureExcerpt => {
  const hosts = new Set<string>();
  const distinct = new Map<string, Distinct>();

  for (const block of collectBlocks(log)) {
    const joined = Str.trimEnd(Arr.join(block.lines, "\n"));
    const error = Str.replaceAll(storeHash, "/nix/store/…-")(joined);
    const key = `${block.job}\n${error}`;

    const entry = distinct.get(key) ?? {
      error,
      hosts: new Set(),
      job: block.job,
    };

    if (Option.isSome(block.host)) {
      hosts.add(block.host.value);
      entry.hosts.add(block.host.value);
    }

    distinct.set(key, entry);
  }

  let text = "";

  for (const entry of distinct.values()) {
    const scope =
      entry.hosts.size > 0 ? ` (${Arr.join([...entry.hosts], ", ")})` : "";

    const section = `### ${entry.job}${scope}\n${entry.error}\n\n`;

    if (text.length + section.length > maxExcerptChars) {
      text += "[further errors truncated]\n";
      break;
    }

    text += section;
  }

  return {
    hosts: Arr.sort([...hosts], Order.String),
    text: Str.trimEnd(text),
  };
};

export interface CheckFailure {
  readonly check: FailedCheck;
  readonly excerpt: FailureExcerpt;
}

export const renderFailures = (failures: ReadonlyArray<CheckFailure>): string =>
  Arr.join(
    Arr.map(failures, ({ check, excerpt }) => {
      const text =
        excerpt.text === ""
          ? "(no Nix error block found; read the job log)"
          : excerpt.text;

      return `## ${check.name}\n${check.url}\n\n${text}`;
    }),
    "\n\n"
  );

const repairableCheck = /^(?:build|checks) /u;

export interface GateFailures {
  readonly failures: ReadonlyArray<CheckFailure>;
  readonly outsideGate: ReadonlyArray<string>;
}

export const readFailures = (
  checks: ReadonlyArray<FailedCheck>
): GateFailures => ({
  failures: Arr.map(checks, (check) => ({
    check,
    excerpt: trimGateLog(check.log),
  })),
  outsideGate: Arr.flatMap(checks, (check) =>
    repairableCheck.test(check.name) ? [] : [check.name]
  ),
});
