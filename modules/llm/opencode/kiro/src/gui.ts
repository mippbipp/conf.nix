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

type SessionData = MountedSession["server"]["data"]["session"];
type SessionInfo = NonNullable<ReturnType<SessionData["get"]>>;

const loaded = (data: SessionData, id: string): SessionInfo | undefined =>
  data.get(id);

function counted(session: MountedSession): ReadonlyArray<string> {
  const data = session.server.data.session;
  return sessionsCounted(
    session.id,
    loaded(data, session.id),
    data.family(data.root(session.id))
  );
}

const element = (
  tag: "div" | "span",
  style: JSX.CSSProperties,
  children: JSX.Element
): JSX.Element => createDynamic(() => tag, { children, style });

const COLOUR: Record<Line["tone"], string> = {
  error: "var(--v2-state-fg-danger)",
  muted: "var(--v2-text-text-muted)",
  title: "var(--v2-text-text-base)",
};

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
    const tip = (props: UiTooltipProps) => ctx.ui.Tooltip(props);
    const button = (props: UiButtonProps) => ctx.ui.Button(props);
    const [answers, setAnswers] = createStore<Record<string, UsageAnswer>>({});
    const [asked, ask] = createSignal(0);
    const again = () => {
      ask((count) => count + 1);
    };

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
