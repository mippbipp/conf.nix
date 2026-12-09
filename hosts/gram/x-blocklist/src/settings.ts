import { Context } from "effect";

export interface BlocklistSettings {
  readonly dryRun: boolean;
  readonly pause: { readonly max: number; readonly min: number };
}

export class Settings extends Context.Service<Settings, BlocklistSettings>()(
  "x-blocklist/settings"
) {}
