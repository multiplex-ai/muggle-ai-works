import type { WaitDeps } from "../../brain/approval/types.js";
import type { LeakDeps } from "../../brain/leak/types.js";
import type { ConnectOptions, SetupDeps } from "../../brain/setup/types.js";

/** Exit codes of `muggle brain`; the last three tell the ends of a wait apart. */
export enum BrainExitCode {
  Success = 0,
  Failure = 1,
  BrainBack = 10,
  Expired = 11,
  Settled = 12,
}

/** The edges the commands act through. */
export interface BrainCommandDeps extends SetupDeps, LeakDeps, WaitDeps {
  homeDirectory: string;
  sessionsPath: string;
  print: (line: string) => void;
  printError: (line: string) => void;
}

/** One command's work, returning its exit code. */
export type BrainCommandRun = (deps: BrainCommandDeps) => number | Promise<number>;

export interface BrainSetupFlags {
  json?: boolean;
}

export interface BrainConnectFlags extends Omit<ConnectOptions, "place"> {
  json?: boolean;
}

export interface BrainResolveFlags {
  named?: string;
  json?: boolean;
}

export interface BrainSlotFlags {
  slot: string;
}

export interface BrainShowFlags extends BrainSlotFlags {
  json?: boolean;
}

export interface BrainApproveFlags extends BrainSlotFlags {
  by: string;
  seen?: string;
}

export interface BrainProposeFlags {
  slot?: string;
  title?: string;
  file?: string;
  implemented?: boolean;
  list?: boolean;
}

export interface BrainRecordFlags {
  slot?: string;
  worktree?: string;
  approved?: string;
}

export interface BrainCheckFlags {
  repo?: string;
  text?: string;
  push?: boolean;
}
