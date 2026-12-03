// The Kiro credits in the desktop app's session header, beside the context
// usage: what the session has spent, with the account's plan and credits
// this month in its tooltip, the same lines as the TUI's sidebar section.
// The server part (index.ts) answers over the RPC in rpc.ts, and says when
// to ask again; sidebar.ts says what the answer shows as. package.nix
// bundles this file into gui-experimental.cjs, which the desktop app loads.
// It has no JSX, so Bun bundles it without Solid's compiler.

/* oxlint-disable typescript/no-unsafe-return, typescript/no-unsafe-assignment -- Solid's JSX.Element includes DOM's Node, which this package's lib leaves out, so the type-aware lint reads it as an error type */

import {
  createKeyed,
  type MountedSession,
  Plugin,
  type SessionScreen,
  Slot,
  type UiButtonProps,
  type UiTooltipProps,
} from "@opencode/plugin/gui";
import { Array as Arr } from "effect";
import {
  createComponent,
  createSignal,
  For,
  type JSX,
  onCleanup,
  Show,
} from "solid-js";
import { createStore } from "solid-js/store";
import { createDynamic } from "solid-js/web";

import { KiroRpc, type UsageAnswer } from "./rpc.ts";
import {
  type Header,
  type Line,
  answerOf,
  header,
  sessionsCounted,
  shown,
  unanswered,
} from "./sidebar.ts";

// whose credits the header counts for session, from its server's data
function counted(session: MountedSession): ReadonlyArray<string> {
  const data = session.server.data.session;
  // undefined until the session has loaded, whatever its type says
  const info: { readonly parentID?: string } | undefined = data.get(session.id);
  return sessionsCounted(session.id, info, data.family(data.root(session.id)));
}

// an element with a style and children, without JSX
const element = (
  tag: "div" | "span",
  style: JSX.CSSProperties,
  children: JSX.Element
): JSX.Element => createDynamic(() => tag, { children, style });

// the header context's colours, from the app's theme variables
const COLOUR: Record<Line["tone"], string> = {
  error: "var(--v2-state-fg-danger)",
  muted: "var(--v2-text-text-muted)",
  title: "var(--v2-text-text-base)",
};

// the tooltip: each line of the section, the plan first
const tooltip = (view: Header): JSX.Element =>
  element(
    "div",
    { display: "flex", "flex-direction": "column", gap: "2px" },
    createComponent(For, {
      children: (line: Line) =>
        element("span", { color: COLOUR[line.tone] }, line.text),
      each: view.rows,
    })
  );

export default Plugin.define({
  setup(ctx) {
    // the app's tooltip and button, as components
    const tip = (props: UiTooltipProps) => ctx.ui.Tooltip(props);
    const button = (props: UiButtonProps) => ctx.ui.Button(props);
    // the last answer for each session, by its key
    const [answers, setAnswers] = createStore<Record<string, UsageAnswer>>({});
    // bumped to ask again
    const [asked, ask] = createSignal(0);
    const again = () => {
      ask((count) => count + 1);
    };

    // What is asked: the routed session's credits, on its own server. Asked
    // again when the session, whose credits it counts, or its directory
    // change, and on every bump.
    createKeyed(
      () => {
        const session = ctx.sessions.current();
        return session === undefined
          ? undefined
          : {
              ids: counted(session),
              session,
              time: asked(),
            };
      },
      ({ ids, session }) => {
        let current = true;
        onCleanup(() => {
          current = false;
        });
        const asking = Promise.try(() =>
          session.server.client
            .rpc(KiroRpc)
            .usage({ sessionIDs: [...ids] }, { location: session.location })
        )
          .then(answerOf)
          .catch(unanswered);
        void asking.then(
          (answer) => current && setAnswers(session.key, answer)
        );
      },
      {
        equals: (before, now) =>
          before.session.key === now.session.key &&
          before.session.location?.directory ===
            now.session.location?.directory &&
          Arr.join(before.ids, ",") === Arr.join(now.ids, ",") &&
          before.time === now.time,
      }
    );

    // Asked again when the server says so, and when a session goes idle.
    // The server says so after every reply that ends well; idle covers the
    // events a reconnecting client misses. A restarted server has a new
    // client, so each one is subscribed to.
    createKeyed(
      () => ctx.sessions.current()?.server.client,
      (client) => {
        onCleanup(client.rpc(KiroRpc).events.on("updated", again));
      }
    );
    createKeyed(
      () => ctx.sessions.current()?.server.data,
      (data) => {
        onCleanup(data.on("session.idle", again));
      }
    );

    // the header item for session, or undefined while it shows none
    const viewOf = (session: MountedSession, screen: SessionScreen) => {
      const answer = answers[session.key];
      const ids = counted(session);
      const providerID =
        screen.composer.model()?.providerID ??
        session.server.data.session.get(session.id)?.model?.providerID;
      if (answer === undefined || !shown(providerID, answer, ids)) {
        // oxlint-disable-next-line unicorn/no-useless-undefined -- the header shows nothing for this session
        return undefined;
      }
      // oxlint-disable-next-line effecttsgo/global-date -- Solid view code, outside any Effect, so there is no Clock
      return header(answer, ids, Date.now());
    };

    // Before the context usage, which the app's context plugin puts in the
    // header at order 10. While the header is too narrow for the title, an
    // icon alone, with the credits in its tooltip.
    ctx.add(Slot, {
      at: "session.header",
      order: 5,
      render: (input) =>
        createComponent(Show, {
          children: (view: Header) =>
            createComponent(tip, {
              children: createComponent(button, {
                get children() {
                  return input.compact ? "" : view.label;
                },
                get icon() {
                  if (view.warning) {
                    return "warning";
                  }
                  return input.compact ? "status" : undefined;
                },
                variant: "ghost-muted",
              }),
              placement: "bottom",
              value: tooltip(view),
            }),
          keyed: true,
          get when() {
            return viewOf(input.session, input.screen);
          },
        }),
    });
  },
});
