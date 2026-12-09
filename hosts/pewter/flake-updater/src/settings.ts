import type { Redacted } from "effect";
import { Context, Duration } from "effect";

export interface UpdaterSettings {
  readonly deadline: Duration.Duration;
  readonly maxRounds: number;
  readonly model: string;
  readonly sessionUrl: string;
}

export class Settings extends Context.Service<Settings, UpdaterSettings>()(
  "flake-updater/settings"
) {}

export interface HostConfig {
  readonly dryRun: boolean;
  readonly repo: string;
  readonly repoDir: string;
  readonly token: Redacted.Redacted;
}

export class Host extends Context.Service<Host, HostConfig>()(
  "flake-updater/settings/Host"
) {}

export const defaultDeadline = Duration.minutes(11 * 60 + 30);
