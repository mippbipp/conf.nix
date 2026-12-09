import type { Option } from "effect";

export interface Account {
  readonly handle: string;
  readonly id: string;
}

export interface AccountsPage {
  readonly accounts: ReadonlyArray<Account>;
  readonly next: Option.Option<string>;
}
