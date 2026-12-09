import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Effect } from "effect";

import type { UsageAnswer } from "../src/rpc.ts";
import {
  answerOf,
  lines,
  header,
  sessionsCounted,
  shown,
  unanswered,
} from "../src/sidebar.ts";

describe("the sidebar", () => {
  it.effect(
    "a root session counts itself and its family, a child only itself",
    () =>
      Effect.sync(() => {
        assert.deepStrictEqual(
          sessionsCounted("ses_root", {}, ["ses_root", "ses_a", "ses_b"]),
          ["ses_root", "ses_a", "ses_b"]
        );
        assert.deepStrictEqual(sessionsCounted("ses_root", {}, ["ses_a"]), [
          "ses_root",
          "ses_a",
        ]);
        assert.deepStrictEqual(
          sessionsCounted("ses_a", { parentID: "ses_root" }, [
            "ses_root",
            "ses_a",
            "ses_b",
          ]),
          ["ses_a"]
        );
        assert.deepStrictEqual(
          sessionsCounted("ses_new", undefined, []),
          ["ses_new"],
          "a session OpenCode hasn't loaded yet counts itself"
        );
      })
  );

  it.effect(
    "the section shows on a Kiro model, or when the sessions counted have spent credits",
    () =>
      Effect.sync(() => {
        const none: UsageAnswer = { account: null, credits: { ses_a: 0 } };
        const spent: UsageAnswer = {
          account: null,
          credits: { ses_a: 0, ses_b: 0.02 },
        };
        assert.isTrue(shown("kiro", none, ["ses_a"]));
        assert.isFalse(shown("anthropic", none, ["ses_a"]));
        assert.isFalse(shown(undefined, none, ["ses_a"]));
        assert.isTrue(shown("anthropic", spent, ["ses_a", "ses_b"]));
        assert.isFalse(
          shown("anthropic", spent, ["ses_a"]),
          "ses_b spent the credits, and a child counts only itself"
        );
        assert.isFalse(
          shown("kiro", undefined, ["ses_a"]),
          "nothing shows before the first answer"
        );
      })
  );

  const NOW = 1_793_192_400_000;
  const ACCOUNT = {
    allowances: [{ limit: 10_000, name: "Credits", used: 8978.62 }],
    checkedAt: NOW,
    plan: "Kiro Pro",
    resetsAt: 1_793_448_000_000,
  };

  it.effect(
    "an account's lines: the plan and its reset, each allowance, and the session's credits",
    () =>
      Effect.sync(() => {
        const answer: UsageAnswer = {
          account: ACCOUNT,
          credits: { ses_a: 0.341, ses_b: 1 },
        };
        assert.deepStrictEqual(lines(answer, ["ses_a", "ses_b"], NOW), [
          { text: "Kiro", tone: "title" },
          { text: "Kiro Pro · resets 31 Oct (3d)", tone: "muted" },
          { text: "8,978.6 / 10,000 credits", tone: "muted" },
          { text: "Session 1.34 credits", tone: "muted" },
        ]);
      })
  );

  it.effect(
    "an allowance over its limit counts up to the overage cap, and a trial has its own line",
    () =>
      Effect.sync(() => {
        const answer: UsageAnswer = {
          account: {
            ...ACCOUNT,
            allowances: [
              {
                limit: 1000,
                name: "Credit",
                overage: {
                  cap: 40_000,
                  charges: 319.14,
                  credits: 7978.62,
                  currency: "USD",
                  enabled: true,
                  rate: 0.04,
                },
                trial: { expiresAt: 1_793_793_600_000, limit: 500, used: 10 },
                used: 8978.62,
              },
              {
                limit: 50,
                name: "Spec",
                trial: { limit: 5, used: 0 },
                used: 3,
              },
            ],
          },
          credits: { ses_a: 12.345 },
        };
        assert.deepStrictEqual(
          Arr.map(lines(answer, ["ses_a"], NOW), (line) => line.text),
          [
            "Kiro",
            "Kiro Pro · resets 31 Oct (3d)",
            "8,978.6 / 40,000 credit",
            "Trial 10 / 500 credit · ends 4 Nov",
            "3 / 50 spec",
            "Trial 0 / 5 spec",
            "Session 12.3 credits",
          ]
        );
      })
  );

  it.effect(
    "with overages turned off, an allowance counts up to the plan's limit",
    () =>
      Effect.sync(() => {
        const answer: UsageAnswer = {
          account: {
            ...ACCOUNT,
            allowances: [
              {
                limit: 1000,
                name: "Credits",
                overage: {
                  cap: 40_000,
                  charges: 8,
                  credits: 200,
                  currency: "USD",
                  enabled: false,
                  rate: 0.04,
                },
                used: 1200,
              },
            ],
          },
          credits: {},
        };
        assert.strictEqual(
          lines(answer, [], NOW)[2]?.text,
          "1,200 / 1,000 credits"
        );
      })
  );

  it.effect(
    "the days to the reset round up, stop at none, and a reset Kiro didn't say leaves the plan",
    () =>
      Effect.sync(() => {
        const plan = (resetsAt: number, now: number) =>
          lines({ account: { ...ACCOUNT, resetsAt }, credits: {} }, [], now)[1]
            ?.text;
        assert.strictEqual(
          plan(ACCOUNT.resetsAt, NOW),
          "Kiro Pro · resets 31 Oct (3d)"
        );
        assert.strictEqual(
          plan(ACCOUNT.resetsAt, 1_793_444_400_000),
          "Kiro Pro · resets 31 Oct (1d)"
        );
        assert.strictEqual(
          plan(ACCOUNT.resetsAt, 1_793_534_400_000),
          "Kiro Pro · resets 31 Oct (0d)"
        );
        assert.strictEqual(plan(0, NOW), "Kiro Pro");
      })
  );

  it.effect(
    "an account that couldn't be read shows why, and the session's credits still",
    () =>
      Effect.sync(() => {
        const answer: UsageAnswer = {
          account: null,
          credits: { ses_a: 0.091 },
          error: "Kiro: Not allowed (HTTP 403)",
        };
        assert.deepStrictEqual(lines(answer, ["ses_a", "ses_gone"], NOW), [
          { text: "Kiro", tone: "title" },
          { text: "Kiro: Not allowed (HTTP 403)", tone: "error" },
          { text: "Session 0.09 credits", tone: "muted" },
        ]);
      })
  );

  it.effect(
    "the desktop header: what the session spent, and the other lines as its tooltip",
    () =>
      Effect.sync(() => {
        const answer: UsageAnswer = {
          account: ACCOUNT,
          credits: { ses_a: 0.341, ses_b: 1 },
        };
        assert.deepStrictEqual(header(answer, ["ses_a", "ses_b"], NOW), {
          label: "1.34 credits",
          rows: [
            { text: "Kiro Pro · resets 31 Oct (3d)", tone: "muted" },
            { text: "8,978.6 / 10,000 credits", tone: "muted" },
            { text: "Session 1.34 credits", tone: "muted" },
          ],
          warning: false,
        });
        const failed = header(
          { account: null, credits: {}, error: "Kiro: Not allowed (HTTP 403)" },
          ["ses_a"],
          NOW
        );
        assert.strictEqual(failed.label, "0 credits");
        assert.isTrue(failed.warning);
      })
  );

  it.effect("what the RPC answers is read against this plugin's schema", () =>
    Effect.sync(() => {
      const answer = { account: ACCOUNT, credits: { ses_a: 1 } };
      assert.deepStrictEqual(answerOf(answer), answer);
      assert.deepStrictEqual(
        answerOf({ account: { plan: "Kiro Pro" }, credits: {} }),
        {
          account: null,
          credits: {},
          error: "Kiro's usage didn't read as expected",
        },
        "an answer from a server still running an older plugin is unreadable"
      );
    })
  );

  it.effect("an RPC that fails answers why", () =>
    Effect.sync(() => {
      const why = unanswered;
      assert.deepStrictEqual(why(new Error("Unable to connect")), {
        account: null,
        credits: {},
        error: "Unable to connect",
      });
      assert.strictEqual(
        why({ message: "No RPC kiro", type: "rpc.not_found" }).error,
        "No RPC kiro"
      );
      assert.strictEqual(why("offline").error, "offline");
    })
  );
});
