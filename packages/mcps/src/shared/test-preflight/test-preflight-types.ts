/** Types for the test preflight at {@link ./test-preflight.ts}. */

import type { AppTargetDetection, AppTargetEnum, IAppTargetRequest } from "../app-target/index.js";
import type { IosMachineReport } from "../ios-toolchain/index.js";

/** Where a user can ask for an iOS test to run. */
export enum TestLocationEnum {
  Here = "here",
  /** Muggle AI's infrastructure. */
  Infrastructure = "infrastructure",
}

/** What to do next for one target. */
export enum TestPreflightActionEnum {
  RunHere = "run-here",
  RunOnInfrastructure = "run-on-infrastructure",
  /** This Mac could run it once set up; infrastructure is only an alternative the user may choose. */
  OfferSetup = "offer-setup",
  /** The machine could not be read, so the user has to choose the location. */
  AskUser = "ask-user",
  /** The user chose a location that cannot run it. */
  Refuse = "refuse",
  /** The user is needed and nobody is there to answer. */
  Stop = "stop",
  /** Web targets follow the web test rules, which this preflight does not decide. */
  UseWebRules = "use-web-rules",
}

export enum TestPreflightOutcomeEnum {
  /** Every target has a decision. */
  Decided = "decided",
  /** The user has to name the target. */
  AskTarget = "ask-target",
  /** The target is unknown and nobody is there to name it. */
  Stopped = "stopped",
}

export interface ITestPreflightRequest extends IAppTargetRequest {
  /** The user's own choice for the iOS target; web targets ignore it. */
  locationChoice?: TestLocationEnum;
  /** Nobody is there to answer a question. */
  isUnattended?: boolean;
}

export interface ITestPreflightDecision {
  target: AppTargetEnum;
  action: TestPreflightActionEnum;
  /** One line to show the user. */
  reason: string;
  /** What was read about this machine; absent when nothing had to be. */
  machine?: IosMachineReport;
}

export interface ITestPreflightResult {
  outcome: TestPreflightOutcomeEnum;
  targetDetection: AppTargetDetection;
  /** One per target, iOS first; empty unless decided. */
  decisions: ITestPreflightDecision[];
  /** One line to show the user. */
  reason: string;
}
