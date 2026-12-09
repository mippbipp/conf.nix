import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
} from "effect";

const Scalar = Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]);

const Attrs = Schema.Record(Schema.String, Scalar);

// A node input is either a node key or a `follows` path.
const InputRef = Schema.Union([Schema.String, Schema.Array(Schema.String)]);

const Node = Schema.Struct({
  flake: Schema.optionalKey(Schema.Boolean),
  inputs: Schema.optionalKey(Schema.Record(Schema.String, InputRef)),
  locked: Schema.optionalKey(Attrs),
  original: Schema.optionalKey(Attrs),
  parent: Schema.optionalKey(Schema.Array(Schema.String)),
});

type LockNode = typeof Node.Type;

export class FlakeLock extends Schema.Class<
  FlakeLock,
  { readonly brand: unique symbol }
>("FlakeLock")({
  nodes: Schema.Record(Schema.String, Node),
  root: Schema.String,
  version: Schema.Finite,
}) {}

export class LockParseError extends Schema.TaggedError<
  LockParseError,
  { readonly brand: unique symbol }
>()("LockParseError", { cause: Schema.Defect() }) {}

export const parseLock = Effect.fn("Lock.parseLock")(function* (text: string) {
  return yield* Schema.decodeEffect(Schema.fromJsonString(FlakeLock))(
    text
  ).pipe(Effect.mapError((cause) => LockParseError.make({ cause })));
});

const sortEntries = <A>(entries: Array<[string, A]>) =>
  Arr.sort(
    entries,
    Order.mapInput(Order.String, (entry: [string, A]) => entry[0])
  );

const sortedAttrs = (attrs: typeof Attrs.Type | undefined) =>
  sortEntries(Rec.toEntries(attrs ?? {}));

const describeRef = (
  lock: FlakeLock,
  ref: typeof InputRef.Type | undefined
): string => {
  if (ref === undefined) {
    return "absent";
  }

  if (!Predicate.isString(ref)) {
    return `follows:${Arr.join(ref, "/")}`;
  }

  const node = lock.nodes[ref];

  if (node === undefined) {
    return "missing";
  }

  const inputs = Arr.map(
    sortEntries(Rec.toEntries(node.inputs ?? {})),
    ([name, child]) => [name, describeRef(lock, child)]
  );

  // oxlint-disable-next-line effecttsgo/global-json -- plain strings, numbers and booleans cannot make stringify throw
  return JSON.stringify([
    sortedAttrs(node.locked),
    sortedAttrs(node.original),
    node.flake ?? true,
    node.parent ?? [],
    inputs,
  ]);
};

const rootInputs = (lock: FlakeLock) => lock.nodes[lock.root]?.inputs ?? {};

const identity = (lock: FlakeLock, name: string): string =>
  describeRef(lock, rootInputs(lock)[name]);

export const inputNames = (lock: FlakeLock): ReadonlyArray<string> =>
  Arr.sort(Rec.keys(rootInputs(lock)), Order.String);

const lockedAttr = (lock: FlakeLock, name: string, attr: string) => {
  const ref = rootInputs(lock)[name];

  if (!Predicate.isString(ref)) {
    return Option.none<string>();
  }

  const value = lock.nodes[ref]?.locked?.[attr];

  return Predicate.isString(value) ? Option.some(value) : Option.none<string>();
};

export const shortRev = (lock: FlakeLock, name: string): string => {
  if (!Rec.has(rootInputs(lock), name)) {
    return "absent";
  }

  return lockedAttr(lock, name, "rev").pipe(
    Option.map(Str.slice(0, 7)),
    Option.orElse(() =>
      lockedAttr(lock, name, "narHash").pipe(Option.map(Str.slice(7, 19)))
    ),
    Option.getOrElse(() => "follows")
  );
};

export interface InputChange {
  readonly from: string;
  readonly name: string;
  readonly to: string;
}

export const sameRevision = (
  a: FlakeLock,
  b: FlakeLock,
  name: string
): boolean => identity(a, name) === identity(b, name);

const fnvOffset = 2_166_136_261;

const fnvPrime = 16_777_619;

/* oxlint-disable eslint/no-bitwise -- FNV-1a is defined in terms of XOR and unsigned shift */
const fnv1a = (text: string): number => {
  let hash = fnvOffset;

  for (const char of text) {
    const point = Option.getOrElse(Str.codePointAt(0)(char), () => 0);

    hash = Math.imul(hash ^ point, fnvPrime);
  }

  return hash >>> 0;
};
/* oxlint-enable eslint/no-bitwise */

export const entryFingerprint = (lock: FlakeLock, name: string): string =>
  fnv1a(identity(lock, name)).toString(16);

export const changedInputs = (
  base: FlakeLock,
  head: FlakeLock
): ReadonlyArray<InputChange> => {
  const names: Array<string> = Arr.dedupe([
    ...inputNames(base),
    ...inputNames(head),
  ]);

  return Arr.flatMap(Arr.sort(names, Order.String), (name: string) => {
    if (sameRevision(base, head, name)) {
      return [];
    }

    return [{ from: shortRev(base, name), name, to: shortRev(head, name) }];
  });
};

export interface LockChange {
  readonly onlyReverts: boolean;
  readonly reverted: ReadonlyArray<string>;
}

export const classifyLockChange = (
  main: FlakeLock,
  before: FlakeLock,
  after: FlakeLock
): LockChange => {
  const names = inputNames(after);

  const sameInputs =
    after.version === before.version &&
    Arr.join(names, "\n") === Arr.join(inputNames(before), "\n");

  const changed = Arr.filter(
    names,
    (name) => !sameRevision(after, before, name)
  );

  const reverted = Arr.filter(changed, (name) =>
    sameRevision(after, main, name)
  );

  return {
    onlyReverts: sameInputs && reverted.length === changed.length,
    reverted,
  };
};

const freshKey = (nodes: Map<string, LockNode>, wanted: string) => {
  let key = wanted;
  let suffix = 2;

  while (nodes.has(key)) {
    key = `${wanted}_${suffix}`;
    suffix += 1;
  }

  return key;
};

// `follows` paths name root inputs, not node keys, so they carry over unchanged.
const copyChildren = (
  main: FlakeLock,
  node: LockNode,
  nodes: Map<string, LockNode>
): LockNode => {
  if (node.inputs === undefined) {
    return node;
  }

  const inputs = Rec.map(node.inputs, (ref) => {
    if (!Predicate.isString(ref)) {
      return ref;
    }

    const child = main.nodes[ref];

    if (child === undefined) {
      return ref;
    }

    const key = freshKey(nodes, ref);
    nodes.set(key, child);
    nodes.set(key, copyChildren(main, child, nodes));

    return key;
  });

  return { ...node, inputs };
};

const reachable = (nodes: Map<string, LockNode>, root: string) => {
  const seen = new Set<string>();
  const pending = [root];

  while (pending.length > 0) {
    const key = pending.pop();

    if (key !== undefined && !seen.has(key)) {
      seen.add(key);

      for (const ref of Rec.values(nodes.get(key)?.inputs ?? {})) {
        if (Predicate.isString(ref)) {
          pending.push(ref);
        }
      }
    }
  }

  return seen;
};

export const revertInputs = (
  branch: FlakeLock,
  main: FlakeLock,
  names: ReadonlyArray<string>
): FlakeLock => {
  const nodes = new Map(Rec.toEntries(branch.nodes));
  const branchRoot = rootInputs(branch);
  const mainRoot = rootInputs(main);

  const swaps = Arr.flatMap(names, (name) => {
    const target = branchRoot[name];
    const source = mainRoot[name];

    const sourceNode = Predicate.isString(source)
      ? main.nodes[source]
      : undefined;

    return Predicate.isString(target) && sourceNode !== undefined
      ? [{ sourceNode, target }]
      : [];
  });

  for (const { target } of swaps) {
    nodes.delete(target);
  }

  const kept = reachable(nodes, branch.root);

  for (const key of nodes.keys()) {
    if (!kept.has(key)) {
      nodes.delete(key);
    }
  }

  for (const { sourceNode, target } of swaps) {
    nodes.set(target, sourceNode);
  }

  for (const { sourceNode, target } of swaps) {
    nodes.set(target, copyChildren(main, sourceNode, nodes));
  }

  return FlakeLock.make({
    nodes: Rec.fromEntries([...nodes.entries()]),
    root: branch.root,
    version: branch.version,
  });
};

const sortRecord = <A>(record: Readonly<Record<string, A>>) =>
  Rec.fromEntries(sortEntries(Rec.toEntries(record)));

const sortOptional = <A>(record: Readonly<Record<string, A>> | undefined) =>
  record === undefined ? undefined : sortRecord(record);

// JSON.stringify drops undefined fields, matching Nix's output for absent keys.
const formatNode = (node: LockNode) => ({
  flake: node.flake,
  inputs: sortOptional(node.inputs),
  locked: sortOptional(node.locked),
  original: sortOptional(node.original),
  parent: node.parent,
});

export const formatLock = (lock: FlakeLock): string =>
  // oxlint-disable-next-line effecttsgo/global-json -- a decoded FlakeLock is plain JSON data, so stringify cannot throw
  `${JSON.stringify(
    {
      nodes: Rec.map(sortRecord(lock.nodes), formatNode),
      root: lock.root,
      version: lock.version,
    },
    null,
    2
  )}\n`;
