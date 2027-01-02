/**
 * The job Works gives Studio for an iOS run on this Mac, and the result Studio writes back.
 */

import type { LlmSource } from "../../../shared/llm-source/llm-source-types.js";
import type { IosRunVerdictEnum } from "../../e2e/contracts/ios-pool-types.js";

/** Why a local iOS job ended without judging the app. */
export enum IosLocalRunInconclusiveReasonEnum {
  /** The paying wallet is empty. */
  InsufficientBalance = "insufficient_balance",
  /** The wallet service could not be reached from this Mac. */
  WalletUnreachable = "wallet_unreachable",
  /** The wallet service answered with an error. */
  WalletRequestFailed = "wallet_request_failed",
  /** The chosen model source did not answer. */
  ModelUnreachable = "model_unreachable",
  /** The user's own plan has no usage left. */
  ModelPlanLimit = "model_plan_limit",
  /** The model declined the call. */
  ModelRefused = "model_refused",
  /** The whole-run time limit passed. */
  RunTimedOut = "run_timed_out",
  /** A named secret had no value in the environment. */
  SecretMissing = "secret_missing",
  /** The build could not be installed or launched. */
  AppNotLaunchable = "app_not_launchable",
  /** The simulator, its driver or Studio broke. */
  HarnessFault = "harness_fault",
}

/** What a local iOS job asks Studio to do. */
export enum IosLocalRunJobKindEnum {
  /** Drive the app toward a task and judge it. */
  Run = "run",
  /** Show that this Mac can drive a simulator, with no app and no model call. */
  Proof = "proof",
}

/** The steps of a proof job, in order. */
export enum IosLocalRunProofStepEnum {
  CreateSimulator = "create_simulator",
  TakeScreenshot = "take_screenshot",
  Tap = "tap",
  DeleteSimulator = "delete_simulator",
}

/** How a local iOS job ended. */
export enum IosLocalRunStatusEnum {
  Passed = "passed",
  /** The app was judged and did not do the task. */
  Failed = "failed",
  Cancelled = "cancelled",
  /** The app was never judged. */
  Inconclusive = "inconclusive",
}

/** How one step of a local iOS run ended. */
export enum IosLocalRunStepOutcomeEnum {
  Success = "success",
  Failure = "failure",
  /** The run ended before the step's outcome was seen. */
  Interrupted = "interrupted",
}

/** Where the simulator tools live on this Mac. */
export interface IIosLocalRunToolPaths {
  /** The Xcode app bundle, or the Developer folder inside it. */
  xcodePath: string;
  /** Folder holding the `idb` and `idb_companion` executables. */
  driverDir: string;
}

/** A secret named in the job; its value travels only in Studio's environment. */
export interface IIosLocalRunSecretReference {
  /** Name the agent knows the secret by. */
  name: string;
  /** Environment variable holding the value. */
  environmentVariableName: string;
}

/** Limits on a local iOS run. */
export interface IIosLocalRunCaps {
  maxSteps: number;
  stepTimeoutMs: number;
  runTimeoutMs: number;
}

/** Fields every local iOS job carries. */
export interface IIosLocalRunJobBase {
  kind: IosLocalRunJobKindEnum;
  runId: string;
  /** Absolute path Studio writes the result JSON to. */
  resultFilePath: string;
  toolPaths: IIosLocalRunToolPaths;
  /** UDID of the simulator the job clones; the template itself is never changed. */
  templateSimulatorUdid: string;
}

/** A job that drives an app toward a task. */
export interface IIosLocalRunAppJob extends IIosLocalRunJobBase {
  kind: IosLocalRunJobKindEnum.Run;
  /** Absolute path of the simulator `.app` bundle. */
  appPath: string;
  /** Short name of the run, for people. */
  title: string;
  /** Plain-language task, expected result included. */
  task: string;
  caps: IIosLocalRunCaps;
  /** `simctl privacy` services granted before launch. */
  permissions: string[];
  secrets: IIosLocalRunSecretReference[];
  /** Project charged for Muggle credit; without one the signed-in user's wallet pays. */
  projectId?: string;
  /** Organization whose balance is checked first, when the project belongs to one. */
  organizationId?: string;
}

/** A job that checks this Mac can drive a simulator. */
export interface IIosLocalRunProofJob extends IIosLocalRunJobBase {
  kind: IosLocalRunJobKindEnum.Proof;
}

/** The job file Works writes and Studio reads. */
export type IosLocalRunJob = IIosLocalRunAppJob | IIosLocalRunProofJob;

/** Where a tap or press landed, as shares of the screen from 0 to 1. */
export interface IIosLocalRunTapMarker {
  x: number;
  y: number;
}

/** One step of a local iOS run. */
export interface IIosLocalRunStep {
  /** Zero-based position in the run. */
  stepIndex: number;
  occurredAtMs: number;
  /** The agent's explanation of the step. */
  description: string;
  /** The action taken (e.g. "tap"), or the declaration that ended the run. */
  actionName: string;
  outcome: IosLocalRunStepOutcomeEnum;
  /** JPEG of the screen the step acted on, in the run's screenshot folder; absent when none was kept. */
  screenshotFileName?: string;
  tapMarker?: IIosLocalRunTapMarker;
}

/** Fields every local iOS result carries. */
export interface IIosLocalRunResultBase {
  kind: IosLocalRunJobKindEnum;
  runId: string;
  status: IosLocalRunStatusEnum;
  /** Set only when the status is inconclusive, and always then. */
  inconclusiveReason?: IosLocalRunInconclusiveReasonEnum;
  /** What the outcome rests on, with secret values removed. */
  evidence: string;
  startedAtMs: number;
  finishedAtMs: number;
}

/** The result of driving an app toward a task. */
export interface IIosLocalRunAppResult extends IIosLocalRunResultBase {
  kind: IosLocalRunJobKindEnum.Run;
  /** The judgement of the app; null unless the status is passed or failed. */
  verdict: IosRunVerdictEnum | null;
  headline: string;
  summary: string;
  modelSource: LlmSource;
  /** Absent when the build could not be read. */
  bundleId?: string;
  /** Simulator model the run used (e.g. "iPhone 17"); absent when none was created. */
  deviceName?: string;
  steps: IIosLocalRunStep[];
  /** JPEG of the last screen, in the run's screenshot folder. */
  finalScreenshotFileName?: string;
}

/** The result of a proof job: passed, cancelled or inconclusive, never failed. */
export interface IIosLocalRunProofResult extends IIosLocalRunResultBase {
  kind: IosLocalRunJobKindEnum.Proof;
  /** The step that broke; absent when the proof passed. */
  failedStep?: IosLocalRunProofStepEnum;
}

/** The result file Studio writes and Works reads. */
export type IosLocalRunResult = IIosLocalRunAppResult | IIosLocalRunProofResult;
