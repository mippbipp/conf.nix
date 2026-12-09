import { Database } from "bun:sqlite";
import { execFile } from "node:child_process";
import {
  access,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import nodePath from "node:path";

import {
  Array as Arr,
  Cause,
  Clock,
  Context,
  DateTime,
  Effect,
  Layer,
  Option,
  Predicate,
  Result,
  Schema,
  Semaphore,
  String as Str,
  type Types,
} from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import { KiroApiError, RefreshError, SignInError } from "./failure.ts";
import { deadline, send } from "./http.ts";
import { field, isOk, isSet } from "./kiro.ts";
import { decodeListedModel, type KiroModel, modelOf } from "./models.ts";
import type { AccountUsage, Allowance } from "./rpc.ts";

const oidc = (region: string) => `https://oidc.${region}.amazonaws.com`;
const management = (region: string) => `https://management.${region}.kiro.dev`;
const refreshURL = (region: string) =>
  `https://prod.${region}.auth.desktop.kiro.dev/refreshToken`;
const DESKTOP_UA = "Kiro-Desktop/0.2.13 (darwin; arm64)";
// A Builder ID sign-in has no profile of its own, and Kiro won't list one
// for it: List-Available-Profiles answers 403, "AWS Builder ID is not
// supported for this operation". kiro-cli and the IDE use this service
// profile.
const BUILDER_ID_START = "https://view.awsapps.com/start";
const BUILDER_ID_PROFILE =
  "arn:aws:codewhisperer:us-east-1:638616132270:profile/AAAACCCCXXXX";
const isBuilderID = (provider: string | null | undefined) =>
  Str.toLowerCase(provider ?? "") === "builderid";

const { delimiter, join } = nodePath;

const filled = (text: string | null | undefined) =>
  text === undefined || text === null || text === "" ? undefined : text;

const env = (name: string) => process.env[name] ?? "";
const home = () => filled(env("HOME")) ?? homedir();

const unknownError = (cause: unknown) => new Cause.UnknownError(cause);

type Method = "social" | "idc" | "external-idp";

interface Cred {
  access: string;
  builderID?: boolean;
  clientId?: string;
  clientSecret?: string;
  dbKey?: string;
  expires: number;
  idePath?: string;
  method: Method;
  profile: string;
  refresh: string;
  region: string;
  tokenURL?: string;
}

const CliToken = Schema.Struct({
  access_token: field(Schema.String),
  client_id: field(Schema.String),
  expires_at: field(Schema.String),
  issuer_url: field(Schema.String),
  profile_arn: field(Schema.String),
  refresh_token: field(Schema.String),
  region: field(Schema.String),
  start_url: field(Schema.String),
  token_endpoint: field(Schema.String),
});
const CliRegistration = Schema.Struct({
  client_id: field(Schema.String),
  client_secret: field(Schema.String),
});
const CliProfile = Schema.Struct({ arn: field(Schema.String) });

const IdeToken = Schema.Struct({
  accessToken: field(Schema.String),
  authMethod: field(Schema.String),
  clientIdHash: field(Schema.String),
  expiresAt: field(Schema.String),
  profileArn: field(Schema.String),
  provider: field(Schema.String),
  refreshToken: field(Schema.String),
  region: field(Schema.String),
});
const IdeRegistration = Schema.Struct({
  clientId: field(Schema.String),
  clientSecret: field(Schema.String),
});

const JsonObject = Schema.Record(Schema.String, Schema.Json);

const decodeCliToken = Schema.decodeUnknownOption(
  Schema.fromJsonString(CliToken)
);
const decodeCliRegistration = Schema.decodeUnknownOption(
  Schema.fromJsonString(CliRegistration)
);
const decodeCliProfile = Schema.decodeUnknownOption(
  Schema.fromJsonString(CliProfile)
);
const decodeIdeToken = Schema.decodeUnknownOption(
  Schema.fromJsonString(IdeToken)
);
const decodeIdeRegistration = Schema.decodeUnknownOption(
  Schema.fromJsonString(IdeRegistration)
);
const decodeJsonObject = Schema.decodeUnknownOption(
  Schema.fromJsonString(JsonObject)
);
const encodeIdeFile = Schema.encodeEffect(
  Schema.fromJsonString(JsonObject, { space: 2 })
);

const parsed = <A>(
  decode: (text: string) => Option.Option<A>,
  text: string | undefined
) => (text === undefined ? undefined : Option.getOrUndefined(decode(text)));

function cliDB() {
  if (process.platform === "win32") {
    return join(
      filled(env("APPDATA")) ?? join(home(), "AppData", "Roaming"),
      "kiro-cli",
      "data.sqlite3"
    );
  }
  if (process.platform === "darwin") {
    return join(
      home(),
      "Library",
      "Application Support",
      "kiro-cli",
      "data.sqlite3"
    );
  }
  return join(home(), ".local", "share", "kiro-cli", "data.sqlite3");
}
const ideDir = () => join(home(), ".aws", "sso", "cache");

const kiroExecutable = Effect.fnUntraced(function* () {
  for (const dir of Str.split(env("PATH"), delimiter)) {
    const path = join(
      dir,
      process.platform === "win32" ? "kiro-cli.exe" : "kiro-cli"
    );
    if (dir !== "" && (yield* isFile(path))) {
      return path;
    }
  }
  for (const path of [
    join(home(), ".local", "bin", "kiro-cli"),
    "/Applications/Kiro CLI.app/Contents/MacOS/kiro-cli",
    "/usr/local/bin/kiro-cli",
    "/opt/homebrew/bin/kiro-cli",
  ]) {
    if (yield* isFile(path)) {
      return path;
    }
  }
  return "";
});
const isFile = (path: string) =>
  Effect.tryPromise({ catch: unknownError, try: () => stat(path) }).pipe(
    Effect.map((stats) => stats.isFile()),
    Effect.orElseSucceed(() => false)
  );

const time = (date: string | null | undefined) =>
  date !== undefined && date !== null && date !== ""
    ? Option.match(DateTime.make(date), {
        onNone: () => 0,
        onSome: DateTime.toEpochMillis,
      })
    : 0;

const withDB = <A>(
  path: string,
  options: { readonly: true } | { readwrite: true },
  run: (db: Database) => A
) =>
  Effect.acquireUseRelease(
    Effect.try({
      catch: unknownError,
      try: () => new Database(path, options),
    }),
    (db) => Effect.try({ catch: unknownError, try: () => run(db) }),
    (db) => Effect.sync(() => db.close())
  );

interface Row {
  value: string | Uint8Array | null;
}

// readText is a value kiro-cli keeps; the state table's values are declared
// BLOB, though kiro-cli writes text.
function readText(db: Database, table: "auth_kv" | "state", key: string) {
  const raw = db
    .query<Row, [string]>(`SELECT value FROM ${table} WHERE key = ?`)
    .get(key)?.value;
  const value = Predicate.isUint8Array(raw)
    ? new TextDecoder().decode(raw)
    : raw;
  return filled(value);
}

const CLI_KINDS = ["social", "odic", "external-idp"] as const;
interface CliRows {
  profile: string | undefined;
  registration: string | undefined;
  tokens: Array<{
    key: string;
    kind: (typeof CLI_KINDS)[number];
    text: string | undefined;
  }>;
}

function cliCred(rows: CliRows): Cred | null {
  for (const { key, kind, text } of rows.tokens) {
    const token = parsed(decodeCliToken, text);
    const accessToken = filled(token?.access_token);
    if (token !== undefined && accessToken !== undefined) {
      const cred: Cred = {
        access: accessToken,
        expires: time(token.expires_at),
        refresh: token.refresh_token ?? "",
        region: filled(token.region) ?? "us-east-1",
        // an AWS sign-in's token names no profile; kiro-cli keeps the one it picked in its state
        dbKey: key,
        method: "social",
        profile:
          filled(token.profile_arn) ??
          filled(parsed(decodeCliProfile, rows.profile)?.arn) ??
          "",
      };
      if (kind === "odic") {
        cred.method = "idc";
        cred.builderID =
          filled(token.start_url) === undefined ||
          token.start_url === BUILDER_ID_START;
        const reg = parsed(decodeCliRegistration, rows.registration);
        if (reg !== undefined) {
          [cred.clientId, cred.clientSecret] = [
            reg.client_id ?? "",
            reg.client_secret ?? "",
          ];
        }
      } else if (kind === "external-idp") {
        cred.method = "external-idp";
        cred.clientId = token.client_id ?? "";
        const issuer = filled(token.issuer_url);
        cred.tokenURL =
          filled(token.token_endpoint) ??
          (issuer === undefined
            ? ""
            : `${Str.replace(/\/$/u, "")(issuer)}/v1/token`);
      }
      return cred;
    }
  }
  return null;
}

const readCLI = Effect.fnUntraced(
  function* () {
    const path = cliDB();
    const exists = yield* Effect.tryPromise({
      catch: unknownError,
      try: () => access(path),
    }).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false)
    );
    if (!exists) {
      return null;
    }
    const rows = yield* withDB(path, { readonly: true }, (db) => ({
      profile: readText(db, "state", "api.codewhisperer.profile"),
      registration: readText(db, "auth_kv", "kirocli:odic:device-registration"),
      tokens: Arr.map(CLI_KINDS, (kind) => {
        const key = `kirocli:${kind}:token`;
        return { key, kind, text: readText(db, "auth_kv", key) };
      }),
    }));
    return cliCred(rows);
  },
  Effect.orElseSucceed(() => null)
);

const readJson = <A>(
  path: string,
  decode: (text: string) => Option.Option<A>
) =>
  Effect.tryPromise({
    catch: unknownError,
    try: () => readFile(path, "utf8"),
  }).pipe(Effect.flatMap((text) => Effect.fromOption(decode(text))));

const readIDE = Effect.fnUntraced(
  function* () {
    const path = join(ideDir(), "kiro-auth-token.json");
    const token = yield* readJson(path, decodeIdeToken);
    const accessToken = filled(token.accessToken);
    if (accessToken === undefined) {
      return null;
    }
    const cred: Cred = {
      access: accessToken,
      builderID: isBuilderID(token.provider),
      expires: time(token.expiresAt),
      idePath: path,
      method: "idc",
      profile: token.profileArn ?? "",
      refresh: token.refreshToken ?? "",
      region: filled(token.region) ?? "us-east-1",
    };
    const clientIdHash = filled(token.clientIdHash);
    if (clientIdHash !== undefined) {
      const reg = yield* readJson(
        join(ideDir(), `${clientIdHash}.json`),
        decodeIdeRegistration
      ).pipe(Effect.option);
      if (Option.isSome(reg)) {
        [cred.clientId, cred.clientSecret] = [
          reg.value.clientId ?? "",
          reg.value.clientSecret ?? "",
        ];
      }
    }
    if (
      Str.toLowerCase(String(token.authMethod)) === "social" ||
      cred.clientId === undefined ||
      cred.clientId === ""
    ) {
      cred.method = "social";
    }
    return cred;
  },
  Effect.orElseSucceed(() => null)
);

const saveBack = Effect.fnUntraced(
  function* (cred: Cred, from: string) {
    const expires = DateTime.formatIso(DateTime.makeUnsafe(cred.expires));
    if (cred.dbKey !== undefined && cred.dbKey !== "") {
      const key = cred.dbKey;
      yield* withDB(cliDB(), { readwrite: true }, (db) => {
        db.run("PRAGMA busy_timeout = 3000");
        // BEGIN IMMEDIATE takes the write lock before the read, so kiro-cli
        // can't write between the check and the update
        db.transaction(() => {
          const stored = parsed(decodeJsonObject, readText(db, "auth_kv", key));
          if (stored === undefined || stored.access_token !== from) {
            return;
          }
          const updated = {
            ...stored,
            access_token: cred.access,
            expires_at: expires,
            refresh_token: cred.refresh,
          };
          const next =
            cred.profile !== "" && cred.method === "social"
              ? { ...updated, profile_arn: cred.profile }
              : updated;
          db.query("UPDATE auth_kv SET value = ? WHERE key = ?").run(
            // oxlint-disable-next-line effecttsgo/global-json -- next is a JSON object read from kiro-cli's row with strings set on it, so stringify cannot throw
            JSON.stringify(next),
            key
          );
        }).immediate();
      });
    } else if (cred.idePath !== undefined && cred.idePath !== "") {
      const path = cred.idePath;
      const tmp = `${path}.opencode-tmp`;
      const stored = yield* readJson(path, decodeJsonObject);
      const text = yield* encodeIdeFile({
        ...stored,
        accessToken: cred.access,
        expiresAt: expires,
        refreshToken: cred.refresh,
      });
      yield* Effect.tryPromise({
        catch: unknownError,
        try: () => writeFile(tmp, text, { mode: 0o600 }),
      });
      const now = yield* readJson(path, decodeJsonObject).pipe(Effect.option);
      const newer = Option.isNone(now) || now.value.accessToken !== from;
      yield* Effect.tryPromise({
        catch: unknownError,
        try: () => (newer ? rm(tmp, { force: true }) : rename(tmp, path)),
      });
    }
  },
  (effect) => Effect.ignore(effect)
);

const NOT_SIGNED_IN =
  "Kiro isn't signed in. Run `kiro-cli login`, then try again.";
const EXPIRED =
  "Kiro's sign-in has expired. Run `kiro-cli login`, then try again.";
const EARLY_MS = 2 * 60 * 1000;
const fresh = (cred: Cred, now: number) =>
  !isSet(cred.expires) || cred.expires - now > EARLY_MS;

const TokenAnswer = Schema.Struct({
  access_token: field(Schema.String),
  accessToken: field(Schema.String),
  expires_in: field(Schema.Finite),
  expiresIn: field(Schema.Finite),
  profileArn: field(Schema.String),
  refresh_token: field(Schema.String),
  refreshToken: field(Schema.String),
});

const refreshFailed = (error: { message: string }) =>
  RefreshError.make({
    message: `Couldn't refresh Kiro's sign-in: ${error.message}`,
  });

const tokenPost = Effect.fnUntraced(
  function* (request: HttpClientRequest.HttpClientRequest) {
    const res = yield* send(HttpClientRequest.acceptJson(request)).pipe(
      Effect.mapError(refreshFailed)
    );
    if ([400, 401, 403].includes(res.status)) {
      return yield* SignInError.make({ message: EXPIRED });
    }
    if (!isOk(res.status)) {
      return yield* refreshFailed({
        message: `${new URL(request.url).host} answered HTTP ${res.status}`,
      });
    }
    return yield* HttpClientResponse.schemaBodyJson(TokenAnswer)(res).pipe(
      Effect.mapError(refreshFailed)
    );
  },
  (effect, request) =>
    effect.pipe(
      deadline(request.url, 30),
      Effect.catchTag("TimeoutError", (timeout) =>
        Effect.fail(refreshFailed(timeout))
      )
    )
);

const kiroCli = (bin: string, args: Array<string>) =>
  Effect.callback<undefined>((resume) => {
    const child = execFile(bin, args, { cwd: home(), timeout: 20_000 }, () =>
      resume(Effect.undefined)
    );
    return Effect.sync(() => {
      child.kill();
    });
  });

interface TokenOut {
  access?: string | null;
  expiresIn?: number | null;
  profile?: string | null;
  refresh?: string | null;
}

const askToken = Effect.fnUntraced(function* (
  cred: Cred,
  refreshToken: string
): Effect.fn.Return<
  TokenOut | undefined,
  SignInError | RefreshError,
  HttpClient.HttpClient
> {
  if (cred.method === "social") {
    const answer = yield* tokenPost(
      HttpClientRequest.post(refreshURL(cred.region)).pipe(
        HttpClientRequest.setHeader("User-Agent", DESKTOP_UA),
        HttpClientRequest.bodyJsonUnsafe({ refreshToken })
      )
    );
    return {
      access: answer.accessToken,
      expiresIn: answer.expiresIn,
      profile: answer.profileArn,
      refresh: answer.refreshToken,
    };
  }
  if (cred.method === "idc") {
    const answer = yield* tokenPost(
      HttpClientRequest.post(`${oidc(cred.region)}/token`).pipe(
        HttpClientRequest.bodyJsonUnsafe({
          clientId: cred.clientId,
          clientSecret: cred.clientSecret,
          grantType: "refresh_token",
          refreshToken,
        })
      )
    );
    return {
      access: answer.accessToken,
      expiresIn: answer.expiresIn,
      refresh: answer.refreshToken,
    };
  }
  const tokenURL = filled(cred.tokenURL);
  if (tokenURL === undefined) {
    return undefined;
  }
  const answer = yield* tokenPost(
    HttpClientRequest.post(tokenURL).pipe(
      HttpClientRequest.bodyUrlParams({
        client_id: cred.clientId ?? "",
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      })
    )
  );
  return {
    access: answer.access_token,
    expiresIn: answer.expires_in,
    refresh: answer.refresh_token,
  };
});

const refresh = Effect.fnUntraced(function* (
  cred: Cred
): Effect.fn.Return<
  { byKiroCli: boolean; cred: Cred },
  SignInError | RefreshError,
  HttpClient.HttpClient
> {
  if (filled(cred.dbKey) !== undefined) {
    const bin = yield* kiroExecutable();
    if (bin !== "") {
      yield* kiroCli(bin, ["debug", "refresh-auth-token"]);
      const reread = yield* readCLI();
      const now = yield* Clock.currentTimeMillis;
      if (
        reread !== null &&
        reread.dbKey === cred.dbKey &&
        reread.access !== cred.access &&
        fresh(reread, now)
      ) {
        return { byKiroCli: true, cred: reread };
      }
    }
  }
  if (cred.refresh === "") {
    return yield* SignInError.make({ message: EXPIRED });
  }
  const out = yield* askToken(cred, cred.refresh);
  const token = filled(out?.access);
  if (out === undefined || token === undefined) {
    return yield* SignInError.make({ message: EXPIRED });
  }
  const expiresIn =
    out.expiresIn !== undefined && out.expiresIn !== null && out.expiresIn > 0
      ? out.expiresIn
      : 3600;
  const now = yield* Clock.currentTimeMillis;
  const refreshed: Cred = {
    ...cred,
    access: token,
    expires: now + expiresIn * 1000,
    profile: filled(out.profile) ?? cred.profile,
  };
  const refreshToken = filled(out.refresh);
  if (refreshToken !== undefined) {
    refreshed.refresh = refreshToken;
  }
  yield* saveBack(refreshed, cred.access);
  return { byKiroCli: false, cred: refreshed };
});

export interface Auth {
  profile: string;
  region: string;
  token: string;
  tokenType: string;
}

export function authHeaders(auth: Pick<Auth, "token" | "tokenType">) {
  const Authorization = `Bearer ${auth.token}`;
  return auth.tokenType === ""
    ? { Authorization }
    : { Authorization, tokentype: auth.tokenType };
}
const tokenType = (cred: Cred) =>
  cred.method === "external-idp" ? "EXTERNAL_IDP" : "";

function regionOf(profile: string, signedIn: string) {
  const parts = Str.split(profile, ":");
  const region = filled(parts[3]);
  if (parts.length > 4 && region !== undefined) {
    return region;
  }
  return Str.startsWith("eu-")(signedIn) ? "eu-central-1" : "us-east-1";
}

type ManagementInput =
  | { query: Record<string, string> }
  | { body: Schema.JsonObject };

interface ManagementCall<A> {
  decode: (json: Schema.Json) => Effect.Effect<A, Schema.SchemaError>;
  input: ManagementInput;
  method: string;
}

const managementCall = Effect.fnUntraced(
  function* <A>(
    auth: Pick<Auth, "token" | "tokenType" | "region">,
    { decode, input, method }: ManagementCall<A>
  ): Effect.fn.Return<A, KiroApiError, HttpClient.HttpClient> {
    const url = `${management(auth.region)}/${method}`;
    const request = (
      "body" in input
        ? HttpClientRequest.bodyJsonUnsafe(
            HttpClientRequest.post(url),
            input.body
          )
        : HttpClientRequest.setUrlParams(
            HttpClientRequest.get(url),
            input.query
          )
    ).pipe(
      HttpClientRequest.setHeaders(authHeaders(auth)),
      HttpClientRequest.acceptJson
    );
    const res = yield* send(request).pipe(Effect.mapError(unreachable(method)));
    if (!isOk(res.status)) {
      const body = yield* res.text.pipe(Effect.orElseSucceed(() => ""));
      return yield* KiroApiError.fromReply(res.status, body);
    }
    return yield* res.json.pipe(
      Effect.flatMap(decode),
      Effect.mapError((error) =>
        KiroApiError.make({
          body: "",
          message: `Kiro's ${method} answer didn't read as expected: ${error.message}`,
          status: 502,
        })
      )
    );
  },
  (effect, auth, { method }) =>
    effect.pipe(
      deadline(management(auth.region), 20),
      Effect.catchTag("TimeoutError", (timeout) =>
        Effect.fail(unreachable(method)(timeout))
      )
    )
);

const unreachable = (method: string) => (error: { message: string }) =>
  KiroApiError.make({
    body: "",
    message: `Couldn't reach Kiro for ${method}: ${error.message}`,
    status: 502,
  });

const Profile = Schema.Struct({ arn: field(Schema.String) });
const Profiles = Schema.Array(Profile);
const decodeProfiles = Schema.decodeUnknownEffect(
  Schema.Struct({ profiles: field(Profiles) })
);

const profileOf = Effect.fnUntraced(function* (
  cred: Cred
): Effect.fn.Return<string, KiroApiError, HttpClient.HttpClient> {
  if (cred.builderID === true) {
    return BUILDER_ID_PROFILE;
  }
  let last = Option.none<KiroApiError>();
  for (const region of ["us-east-1", "eu-central-1"]) {
    const out = yield* managementCall(
      { region, token: cred.access, tokenType: tokenType(cred) },
      {
        decode: decodeProfiles,
        input: { body: {} },
        method: "List-Available-Profiles",
      }
    ).pipe(Effect.result);
    if (Result.isSuccess(out)) {
      for (const profile of out.success.profiles ?? []) {
        const arn = filled(profile.arn);
        if (arn !== undefined) {
          return arn;
        }
      }
    } else if (
      cred.method === "idc" &&
      out.failure.status === 403 &&
      Str.includes("Builder ID")(out.failure.body)
    ) {
      return BUILDER_ID_PROFILE;
    } else {
      last = Option.some(out.failure);
    }
  }
  return yield* Option.getOrElse(last, () =>
    KiroApiError.make({
      body: "",
      message: "Kiro has no profile for this sign-in",
      status: 502,
    })
  );
});

const amount = field(Schema.Finite);
const when = field(Schema.Union([Schema.Finite, Schema.String]));
const FreeTrialInfo = Schema.Struct({
  currentUsage: amount,
  currentUsageWithPrecision: amount,
  freeTrialExpiry: when,
  freeTrialStatus: field(Schema.String),
  usageLimit: amount,
  usageLimitWithPrecision: amount,
});
const Breakdown = Schema.Struct({
  currency: field(Schema.String),
  currentOverages: amount,
  currentOveragesWithPrecision: amount,
  currentUsage: amount,
  currentUsageWithPrecision: amount,
  displayName: field(Schema.String),
  displayNamePlural: field(Schema.String),
  freeTrialInfo: field(FreeTrialInfo),
  nextDateReset: when,
  overageCap: amount,
  overageCapWithPrecision: amount,
  overageCharges: amount,
  overageRate: amount,
  resourceType: field(Schema.String),
  usageLimit: amount,
  usageLimitWithPrecision: amount,
});
const Breakdowns = Schema.Array(Breakdown);
const OverageConfiguration = Schema.Struct({
  overageStatus: field(Schema.String),
});
const SubscriptionInfo = Schema.Struct({
  subscriptionTitle: field(Schema.String),
});
const decodeUsageLimits = Schema.decodeUnknownEffect(
  Schema.Struct({
    nextDateReset: when,
    overageConfiguration: field(OverageConfiguration),
    subscriptionInfo: field(SubscriptionInfo),
    usageBreakdownList: field(Breakdowns),
  })
);

const millis = (date: number | string | null | undefined) =>
  Predicate.isNumber(date) ? (date > 1e12 ? date : date * 1000) : time(date);
const planName = (title: string | null | undefined) =>
  // oxlint-disable-next-line effecttsgo/prefer-effect-string -- effect/String.replaceAll takes no replacer function
  Str.toLowerCase(filled(title) ?? "Kiro").replaceAll(/\b\p{L}/gu, (letter) =>
    Str.toUpperCase(letter)
  );

type UsageLimits = Effect.Success<ReturnType<typeof decodeUsageLimits>>;
type Breakdown = typeof Breakdown.Type;

function trialOf(breakdown: Breakdown) {
  const trial = breakdown.freeTrialInfo;
  return trial?.freeTrialStatus === "ACTIVE" ? activeTrial(trial) : undefined;
}

function activeTrial(trial: typeof FreeTrialInfo.Type) {
  const expiresAt = millis(trial.freeTrialExpiry);
  const out: Types.Mutable<NonNullable<Allowance["trial"]>> = {
    limit: trial.usageLimitWithPrecision ?? trial.usageLimit ?? 0,
    used: trial.currentUsageWithPrecision ?? trial.currentUsage ?? 0,
  };
  if (isSet(expiresAt)) {
    out.expiresAt = expiresAt;
  }
  return out;
}

function overageOf(breakdown: Breakdown, enabled: boolean) {
  const over =
    breakdown.currentOveragesWithPrecision ?? breakdown.currentOverages ?? 0;
  const charges = breakdown.overageCharges ?? 0;
  const shown = enabled || over > 0 || isSet(charges);
  return shown
    ? {
        cap: breakdown.overageCapWithPrecision ?? breakdown.overageCap ?? 0,
        charges,
        credits: over,
        currency: filled(breakdown.currency) ?? "USD",
        enabled,
        rate: breakdown.overageRate ?? 0,
      }
    : undefined;
}

function allowanceOf(
  breakdown: Breakdown,
  enabled: boolean
): Allowance | undefined {
  const trial = trialOf(breakdown);
  const limit = breakdown.usageLimitWithPrecision ?? breakdown.usageLimit ?? 0;
  if (!isSet(limit) && !isSet(trial?.limit ?? 0)) {
    return undefined;
  }
  const overage = overageOf(breakdown, enabled);
  const allowance: Types.Mutable<Allowance> = {
    limit,
    name:
      filled(breakdown.displayNamePlural) ??
      filled(breakdown.displayName) ??
      filled(breakdown.resourceType) ??
      "Credits",
    used: breakdown.currentUsageWithPrecision ?? breakdown.currentUsage ?? 0,
  };
  if (overage !== undefined) {
    allowance.overage = overage;
  }
  if (trial !== undefined) {
    allowance.trial = trial;
  }
  return allowance;
}

function accountUsage(limits: UsageLimits, checkedAt: number): AccountUsage {
  const enabled = limits.overageConfiguration?.overageStatus === "ENABLED";
  const allowances: Array<Allowance> = [];
  let resetsAt = millis(limits.nextDateReset);
  for (const breakdown of limits.usageBreakdownList ?? []) {
    const allowance = allowanceOf(breakdown, enabled);
    if (allowance !== undefined) {
      allowances.push(allowance);
      if (!isSet(resetsAt)) {
        resetsAt = millis(breakdown.nextDateReset);
      }
    }
  }
  return {
    allowances,
    checkedAt,
    plan: planName(limits.subscriptionInfo?.subscriptionTitle),
    resetsAt,
  };
}

const readUsage = Effect.fnUntraced(function* (auth: Auth) {
  const limits = yield* managementCall(auth, {
    decode: decodeUsageLimits,
    input: {
      query: {
        origin: "KIRO_CLI",
        profileArn: auth.profile,
        resourceType: "CREDIT",
      },
    },
    method: "Get-Usage-Limits",
  });
  const checkedAt = yield* Clock.currentTimeMillis;
  return accountUsage(limits, checkedAt);
});

const UnknownModels = Schema.Array(Schema.Unknown);
const DefaultModel = Schema.Struct({ modelId: field(Schema.String) });
const decodeModelsPage = Schema.decodeUnknownEffect(
  Schema.Struct({
    defaultModel: field(DefaultModel),
    models: field(UnknownModels),
    nextToken: field(Schema.String),
  })
);

const listModels = Effect.fnUntraced(function* (auth: Auth) {
  const list: Array<KiroModel> = [];
  let defaultModel = Option.none<string>();
  let next = "";
  for (let i = 0; i < 20; i += 1) {
    const first = { origin: "KIRO_CLI", profileArn: auth.profile };
    const query = next === "" ? first : { ...first, nextToken: next };
    const page = yield* managementCall(auth, {
      decode: decodeModelsPage,
      input: { query },
      method: "List-Available-Models",
    });
    if (Option.isNone(defaultModel)) {
      defaultModel = Option.fromNullishOr(page.defaultModel?.modelId);
    }
    for (const model of page.models ?? []) {
      const listed = decodeListedModel(model);
      if (Option.isSome(listed)) {
        list.push(modelOf(listed.value));
      }
    }
    next = page.nextToken ?? "";
    if (next === "") {
      break;
    }
  }
  if (list.length === 0) {
    return yield* KiroApiError.make({
      body: "",
      message: "Kiro listed no models",
      status: 502,
    });
  }
  const i = Option.getOrElse(
    Arr.findFirstIndex(list, (model) =>
      Option.contains(defaultModel, model.id)
    ),
    () => 0
  );
  if (i > 0) {
    list.unshift(...list.splice(i, 1));
  }
  return list;
});

type AccountError = SignInError | RefreshError | KiroApiError;

export class KiroAccount extends Context.Service<
  KiroAccount,
  {
    readonly credentials: (
      rejected?: string
    ) => Effect.Effect<Auth, AccountError>;
    readonly models: Effect.Effect<ReadonlyArray<KiroModel>, AccountError>;
    readonly usage: Effect.Effect<AccountUsage, AccountError>;
  }
>()("opencode-kiro/account/KiroAccount") {
  public static readonly layer = Layer.effect(
    KiroAccount,
    Effect.gen(function* () {
      const http = yield* HttpClient.HttpClient;
      const lock = yield* Semaphore.make(1);
      const refreshedFrom = new Map<string, Cred>();
      const profiles = new Map<
        string | undefined,
        { profile: string; refresh: string }
      >();

      const credentials = Effect.fn("KiroAccount.credentials")(
        function* (rejected?: string) {
          let cred = (yield* readCLI()) ?? (yield* readIDE());
          if (cred === null) {
            return yield* SignInError.make({ message: NOT_SIGNED_IN });
          }
          for (let i = 0; i < 16; i += 1) {
            const newer = refreshedFrom.get(cred.access);
            if (newer === undefined) {
              break;
            }
            cred = newer;
          }
          let listedUnder = cred.refresh;
          const now = yield* Clock.currentTimeMillis;
          if (!fresh(cred, now) || cred.access === rejected) {
            const out = yield* refresh(cred);
            refreshedFrom.set(cred.access, out.cred);
            const [oldest] = refreshedFrom.keys();
            if (refreshedFrom.size > 16 && oldest !== undefined) {
              refreshedFrom.delete(oldest);
            }
            ({ cred } = out);
            if (out.byKiroCli) {
              listedUnder = cred.refresh;
            }
          }
          const source = cred.dbKey ?? cred.idePath;
          const known = profiles.get(source);
          if (cred.profile === "") {
            cred.profile =
              known?.refresh === listedUnder
                ? known.profile
                : yield* profileOf(cred);
          }
          profiles.set(source, {
            profile: cred.profile,
            refresh: cred.refresh,
          });
          return {
            profile: cred.profile,
            region: regionOf(cred.profile, cred.region),
            token: cred.access,
            tokenType: tokenType(cred),
          };
        },
        lock.withPermits(1),
        Effect.provideService(HttpClient.HttpClient, http)
      );

      const usage = credentials().pipe(
        Effect.flatMap(readUsage),
        Effect.provideService(HttpClient.HttpClient, http)
      );
      const models = credentials().pipe(
        Effect.flatMap(listModels),
        Effect.provideService(HttpClient.HttpClient, http)
      );

      return KiroAccount.of({ credentials, models, usage });
    })
  );
}
