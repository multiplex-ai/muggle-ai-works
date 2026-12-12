/** Where a run's handover to the person at the computer stands, as Studio prints it on stdout. */
export enum UserHandoverStateEnum {
  /** Studio handed the browser to the person and waits for them. */
  Waiting = "waiting",
  /** The wait is over; the outcome says how. */
  Ended = "ended",
  /** The person entered a secret in its Studio panel; the launcher saves it and answers with the entry's metadata. */
  Submitted = "submitted",
}

/** How a handover to the person at the computer ended. */
export enum UserHandoverOutcomeEnum {
  /** The person clicked Resume; the run goes on from the page as they left it. */
  Resumed = "resumed",
  /** No one clicked Resume within the handover time limit; the run stops. */
  TimedOut = "timed_out",
  /** The person clicked Stop run. */
  StoppedByPerson = "stopped_by_person",
  /** The launcher cancelled the run during the wait. */
  CancelledByLauncher = "cancelled_by_launcher",
  /** The step needs a person and the run had no visible window, so it fails without waiting. */
  NoWindow = "no_window",
  /** The step asks the caller for input and the run is not interactive, so it fails without waiting. */
  NotInteractive = "not_interactive",
}

/** Where the person answered a run's wait. A wire contract with Studio. */
export enum UserHandoverAnswerSourceEnum {
  /** A button, field or panel in the Muggle Test window. */
  Window = "window",
  /** The coding agent's chat, through the respond tool. */
  Agent = "agent",
}

/** What an answer written to the run's answer file does. A wire contract with Studio. */
export enum UserHandoverAnswerActionEnum {
  /** Resume the run; a yes to a confirmation. */
  Resume = "resume",
  /** Stop the run as cancelled by the person; a no to an input request. */
  Stop = "stop",
  /** Resume the run and hand the person's message to the step predictor. */
  Message = "message",
  /** Answer a text request with a value, or a secret request with the saved entry. */
  Answer = "answer",
}

/** What an input request asks the caller for. A wire contract with Studio. */
export enum InputRequestKindEnum {
  Confirmation = "confirmation",
  Text = "text",
  Account = "account",
  PaymentCard = "payment_card",
  PaymentConfirmation = "payment_confirmation",
}

/** The kind of a local safe entry an input request saves. A wire contract with Studio. */
export enum SecretEntryKindEnum {
  Account = "account",
  PaymentCard = "payment_card",
}

/**
 * What a run asks its caller for in an input request; never the answer.
 *
 * Output shape: `{ kind: "confirmation", prompt: "Publish this post?", content: "Launch day!", destination: "x.com/muggle_ai" }`
 */
export interface IInputRequest {
  kind: InputRequestKindEnum;
  /** One sentence the person reads. */
  prompt: string;
  /** The exact content to confirm; a payment's amount. */
  content?: string;
  /** Where the content goes, where a code was sent, or a payment's payee. */
  destination?: string;
  /** The site an account or card belongs to. */
  site?: string;
  /** A payment confirmation's card entry. */
  entryName?: string;
}

/**
 * What the run and the coding agent learn about a local safe entry: never a value.
 *
 * Output shape: `{ name: "account_mcpservers_org", kind: "account", site: "mcpservers.org", fieldNames: ["identifier", "password"], hint: "s•••@muggle-ai.com" }`
 */
export interface ISecretEntryMetadata {
  name: string;
  kind: SecretEntryKindEnum;
  site: string;
  fieldNames: string[];
  /** An identifier with its middle masked, or a card's brand and last four. */
  hint: string;
}

/**
 * One handover line Studio printed.
 *
 * Output shape: `{ state: "waiting", instruction: "Type the code X texted you, then click Resume", stepNumber: 3, timeoutSeconds: 300 }`
 */
export interface IStudioUserHandoverEvent {
  /** Whether the wait starts or ended. */
  state: UserHandoverStateEnum;
  /** The one-sentence instruction shown to the person. */
  instruction: string;
  /** The 1-based step that hands over. */
  stepNumber: number;
  /** How long Studio waits for the person; on a waiting line only, and absent when Studio named none. */
  timeoutSeconds?: number;
  /** How the wait ended; on every ended line. */
  outcome?: UserHandoverOutcomeEnum;
  /** The wait's identity, which an answer names; absent from an older Studio. */
  handoverId?: string;
  /** The page as it was when the wait started; on a waiting line. */
  screenshotPath?: string;
  /** Where the person answered; on an ended line for an answer. */
  answeredFrom?: UserHandoverAnswerSourceEnum;
  /** True on an ended line when the answer carried a message for the run. */
  withMessage?: boolean;
  /** What the run asks its caller for, when the wait is an input request. */
  inputRequest?: IInputRequest;
  /** The safe entry a secret request settled on; on its ended line. */
  secretEntry?: ISecretEntryMetadata;
}

/** Told each handover line Studio prints, in order. */
export type StudioUserHandoverListener = (handoverEvent: IStudioUserHandoverEvent) => void;

/**
 * A run's latest handover to the person at the computer, as the run record keeps it.
 *
 * Output shape: `{ state: "ended", instruction: "Type the code X texted you, then click Resume", stepNumber: 3, startedAt: "2026-12-07T10:00:00.000Z", outcome: "resumed" }`
 */
export interface IRunUserHandover {
  /** Whether Studio still waits for the person. */
  state: UserHandoverStateEnum;
  /** The one-sentence instruction shown to the person. */
  instruction: string;
  /** The 1-based step that hands over. */
  stepNumber: number;
  /** When the wait started (ISO 8601); when Studio reported the ending, for a handover that never waited. */
  startedAt: string;
  /** How the wait ended; absent while it lasts. */
  outcome?: UserHandoverOutcomeEnum;
  /** The wait's identity, which the respond tool names in its answer; absent from an older Studio. */
  handoverId?: string;
  /** The page as it was when the wait started; kept only while the wait lasts. */
  screenshotPath?: string;
  /** Where the person answered. */
  answeredFrom?: UserHandoverAnswerSourceEnum;
  /** True when the answer carried a message for the run. */
  withMessage?: boolean;
  /** What the run asks its caller for, when the wait is an input request. */
  inputRequest?: IInputRequest;
  /** The safe entry a secret request settled on. */
  secretEntry?: ISecretEntryMetadata;
}

/** Told each change to a run's handover record, in order, with the run's id. */
export type RunUserHandoverListener = (userHandover: IRunUserHandover, runId: string) => void;
