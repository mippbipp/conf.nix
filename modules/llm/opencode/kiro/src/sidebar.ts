import { Array as Arr, Option, Schema, String as Str } from "effect";

import { ID, isSet } from "./kiro.ts";
import { type Allowance, UsageAnswer } from "./rpc.ts";

const decodeAnswer = Schema.decodeUnknownOption(UsageAnswer);
const decodeReason = Schema.decodeUnknownOption(
  Schema.Struct({ message: Schema.NonEmptyString })
);

export const answerOf = (out: unknown): UsageAnswer =>
  Option.getOrElse(decodeAnswer(out), () => ({
    account: null,
    credits: {},
    error: "Kiro's usage didn't read as expected",
  }));

export const unanswered = (cause: unknown): UsageAnswer => ({
  account: null,
  credits: {},
  error: Option.match(decodeReason(cause), {
    onNone: () => String(cause),
    onSome: (reason) => reason.message,
  }),
});

export function sessionsCounted(
  sessionID: string,
  session: { readonly parentID?: string } | undefined,
  family: ReadonlyArray<string>
): ReadonlyArray<string> {
  if (
    session === undefined ||
    (session.parentID !== undefined && session.parentID !== "")
  ) {
    return [sessionID];
  }
  return [...new Set([sessionID, ...family])];
}

const creditsOf = (answer: UsageAnswer, sessionIDs: ReadonlyArray<string>) =>
  Arr.reduce(sessionIDs, 0, (sum, id) => sum + (answer.credits[id] ?? 0));

export function shown(
  providerID: string | undefined,
  answer: UsageAnswer | undefined,
  sessionIDs: ReadonlyArray<string>
): boolean {
  if (answer === undefined) {
    return false;
  }
  return providerID === ID || creditsOf(answer, sessionIDs) > 0;
}

export interface Line {
  readonly text: string;
  readonly tone: "title" | "muted" | "error";
}

const DAY = 24 * 60 * 60 * 1000;
const amount = (value: number, digits = 1) =>
  new Intl.NumberFormat("en-GB", { maximumFractionDigits: digits }).format(
    value
  );
const dayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});
const day = (ms: number) => dayFormat.format(ms);
const spent = (credits: number) => amount(credits, credits < 10 ? 2 : 1);

function planLine(plan: string, resetsAt: number, now: number) {
  if (!isSet(resetsAt)) {
    return plan;
  }
  const days = Math.max(0, Math.ceil((resetsAt - now) / DAY));
  return `${plan} · resets ${day(resetsAt)} (${days}d)`;
}

function allowanceLines(allowance: Allowance): Array<Line> {
  const unit = Str.toLowerCase(allowance.name);
  const cap =
    allowance.overage?.enabled === true && allowance.overage.cap !== 0
      ? allowance.overage.cap
      : allowance.limit;
  const out: Array<Line> = [
    {
      text: `${amount(allowance.used)} / ${amount(cap)} ${unit}`,
      tone: "muted",
    },
  ];
  const { trial } = allowance;
  if (trial !== undefined) {
    const ends =
      trial.expiresAt !== undefined && isSet(trial.expiresAt)
        ? ` · ends ${day(trial.expiresAt)}`
        : "";
    out.push({
      text: `Trial ${amount(trial.used)} / ${amount(trial.limit)} ${unit}${ends}`,
      tone: "muted",
    });
  }
  return out;
}

export function lines(
  answer: UsageAnswer,
  sessionIDs: ReadonlyArray<string>,
  now: number
): Array<Line> {
  const out: Array<Line> = [{ text: "Kiro", tone: "title" }];
  if (answer.account !== null) {
    out.push({
      text: planLine(answer.account.plan, answer.account.resetsAt, now),
      tone: "muted",
    });
    for (const allowance of answer.account.allowances) {
      out.push(...allowanceLines(allowance));
    }
  }
  if (answer.error !== undefined && answer.error !== "") {
    out.push({ text: answer.error, tone: "error" });
  }
  out.push({
    text: `Session ${spent(creditsOf(answer, sessionIDs))} credits`,
    tone: "muted",
  });
  return out;
}

export interface Header {
  readonly label: string;
  readonly rows: ReadonlyArray<Line>;
  readonly warning: boolean;
}

export function header(
  answer: UsageAnswer,
  sessionIDs: ReadonlyArray<string>,
  now: number
): Header {
  const [, ...rows] = lines(answer, sessionIDs, now);
  return {
    label: `${spent(creditsOf(answer, sessionIDs))} credits`,
    rows,
    warning: Arr.some(rows, (row) => row.tone === "error"),
  };
}
