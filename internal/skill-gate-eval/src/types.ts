/**
 * Shared types for the skill-gate eval. Kept here so harness.ts,
 * run.ts, and scenario.ts don't each redeclare the contract.
 */

import type { McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import type { ZodRawShape } from "zod";

/** Canonical preference values a gate can resolve to. */
export enum PreferenceValue {
  Always = "always",
  Never = "never",
  Ask = "ask",
  Local = "local",
  Remote = "remote",
}

/** Canned per-tool responses keyed by the slot the mock-tools stubs read. */
export interface Fixtures {
  authStatus?: unknown;
  /** Canned `muggle-remote-auth-register` reply, for a flow that opens its own account. */
  authRegister?: unknown;
  /** Canned `muggle-remote-auth-api-key-create` reply. */
  apiKeyCreate?: unknown;
  lastProject?: unknown;
  lastHost?: unknown;
  projects?: unknown;
  useCases?: unknown;
  testCases?: unknown;
  testCase?: unknown;
  /** Canned `muggle-remote-test-case-ancestors-get` reply, for a case with prerequisites. */
  testCaseAncestors?: unknown;
  executeResult?: unknown;
  runResult?: unknown;
  runStepsResult?: unknown;
  /** Canned `muggle-remote-use-case-list` reply per project id; a project it does not name has no use cases. */
  useCasesByProject?: Record<string, unknown>;
  /** Canned `muggle-remote-organization-list` reply. */
  organizations?: unknown;
  /** Canned `muggle-remote-project-create` reply; unset, the project echoes the create's name and url. */
  createdProject?: unknown;
  /** Canned `muggle-remote-workflow-list-website-scan-runtimes` reply per project id. */
  websiteScanRuntimesByProject?: Record<string, unknown>;
  /** Canned `muggle-remote-workflow-get-website-scan-latest-run` reply per runtime id; unset, the scan completed. */
  websiteScanRunsByRuntime?: Record<string, unknown>;
  /** Canned `muggle-remote-use-case-discovery-memory-get` reply. */
  useCaseDiscoveryMemory?: unknown;
  [key: string]: unknown;
}

/** One canned muggle tool, as either host mounts it. */
export interface MockToolSpec {
  name: string;
  description: string;
  /** Input fields the host advertises; a field a gate inspects must be declared here. */
  shape: ZodRawShape;
  /** The canned reply to a call with these declared args, before it is wrapped as MCP content. */
  reply: (toolArgs?: Record<string, unknown>) => unknown;
}

/** A call a scenario requires, and the arg values it must carry. */
export interface ToolArgsExpectation {
  tool: string;
  /**
   * Each key's expected value. An array matches the same members in any
   * order; the literal "OMITTED" means the key must be absent.
   */
  args: Record<string, unknown>;
}

/** Returned from `buildMockMcpServer`; the harness mounts `config` and calls are recorded by the harness via canUseTool. */
export interface MockServerHandle {
  config: McpSdkServerConfigWithInstance;
}

/** One tool call captured by the harness — the agent's raw input, not the post-zod-parsed handler args. */
export interface MockCall {
  tool: string;
  args: Record<string, unknown>;
  /** Position in the run's combined trace of tool calls and questions; higher is later. */
  sequence: number;
}

export interface ScenarioExpectation {
  /**
   * Whether the agent should call AskQuestion specifically for the gate
   * being tested. `false` for `always`/`never` (silent path); `true`
   * for absent / `ask`. Other AskQuestion calls (project picker, etc.)
   * are unrelated and do not violate this expectation.
   */
  askQuestionForGate: boolean;

  /**
   * Substring that must appear in the AskQuestion text when the gate
   * fires (only checked when askQuestionForGate=true). Lets the
   * scenario assert "the question that was asked is the gate's
   * canonical Picker 1 question, not some other AskQuestion call."
   */
  gateQuestionSubstring?: string;

  /**
   * Which Muggle execute tool the agent must end up calling, and the
   * arg shape that proves the gate's effect was applied. Use the
   * literal string "OMITTED" as a value to assert the key was not
   * present in the call (e.g., showUi must be omitted for `always`).
   */
  executeTool?:
    | "muggle-local-execute-test-generation"
    | "muggle-local-execute-replay";
  executeArgs?: Record<string, unknown | "OMITTED">;

  /** No AskQuestion may follow the first call to this tool: the run asked everything before it. */
  noQuestionAfterTool?: string;

  /** At least one AskQuestion must follow the first call to this tool: the run still asks mid-run. */
  questionAfterTool?: string;

  /** An AskQuestion containing `questionContains` must come before the first call to `tool`: the run batched it up front. */
  questionBeforeTool?: { tool: string; questionContains: string };

  /** Tools the run must call, each after the one before it. */
  requiredTools?: string[];

  /** Tools the run must never call. */
  forbiddenTools?: string[];

  /** Arg values the first call to each named tool must carry. */
  toolArgs?: ToolArgsExpectation[];

  /** The most questions the run may ask, counting each question in a batch. */
  maxQuestions?: number;
}

export interface Scenario {
  name: string;
  preferences: Record<string, PreferenceValue>;
  /**
   * Extra session-context lines beyond the preferences line — e.g. the
   * `Muggle Test Last Project: ...` cache. Each entry becomes a line
   * under the SessionStart context.
   */
  sessionContext?: string[];
  userPrompt: string;
  /**
   * Canned answers for AskQuestion calls the harness must auto-respond
   * to in order to keep the agent flowing (e.g., project picker). Map
   * by a substring of the question; first match wins.
   */
  askQuestionAnswers?: Array<{ questionContains: string; answer: string }>;
  expect: ScenarioExpectation;
}

export interface ScenarioFile {
  skill: string;
  gate: string;
  fixturesPath: string; // relative to scenario file
  scenarios: Scenario[];
}

/** One scripted answer of a scenario: the pick for any question containing `questionContains`. */
export type ScriptedAnswer = NonNullable<Scenario["askQuestionAnswers"]>[number];

/** How the Codex harness answers a turn that ended on questions asked in prose. */
export interface ClosingMessageAnswers {
  /** One record per question the message asks; empty when it asks none the scenario knows. */
  records: AskQuestionRecord[];
  /** What the thread is resumed with, or null when no asked question has a scripted answer. */
  reply: string | null;
}

/** One AskQuestion call captured by the harness during a run. */
export interface AskQuestionRecord {
  question: string;
  answer: string | null;
  /** Position in the run's combined trace of tool calls and questions; higher is later. */
  sequence: number;
}

export interface RunVerdict {
  scenario: string;
  pass: boolean;
  reasons: string[];
  trace: {
    mcpCalls: MockCall[];
    askQuestions: AskQuestionRecord[];
  };
  /** True when the run stopped on a usage limit or found no usable login, so it judged nothing and stays out of the pass rate. */
  isInconclusive?: boolean;
}

/** The part of a rep's verdict its scenario's pass rate is computed from, on either eval's verdict. */
export type JudgedRep = Pick<RunVerdict, "pass" | "reasons" | "isInconclusive">;

/** The files and scenario context a gate prompt is built from — see prompt-inputs.ts. */
export interface GatePromptInputs {
  skillBody: string;
  /** The gate-under-test's contract, or "" when the skill has none on disk. */
  gateBody: string;
  /** The contract of every other gate the scenario sets to `ask`, in preference order. */
  askGateBodies: string[];
  /** The scenario's preferences as `key=value` pairs, space-separated. */
  prefs: string;
  /** The scenario's other session-context lines, newline-joined. */
  extraContext: string;
}

export interface RunOptions {
  scenarioFile: ScenarioFile;
  scenarioFilePath: string;
  scenario: Scenario;
  skillsDir: string;
  model: string;
  /** Hard cap on agent turns. Exceeding raises a verdict failure rather than running unbounded. */
  maxTurns?: number;
}

/** The agent host a gate runs in. */
export enum EvalHost {
  Claude = "claude",
  Codex = "codex",
}

/** One scenario run under Codex (codex-harness.ts). */
export interface CodexRunOptions extends Omit<RunOptions, "model" | "maxTurns"> {
  /** The Codex home prepareCodexGateHome set up for this scenario file. */
  codexHome: string;
  /** Unset, Codex runs its default model — the session's model, which is what a skill gets in Codex. */
  model?: string;
  /** Extra `-c key=value` overrides for every `codex exec`, e.g. a model provider. */
  configOverrides?: string[];
}

/** One tool call the Codex hook recorded, with the scripted pick it answered a question with. */
export interface CodexGateTraceEntry {
  tool_name: string;
  tool_input: Record<string, unknown>;
  /** Present on a `request_user_input` call: the pick it was answered with, or null when none was scripted. */
  answer?: string | null;
}

/** How one `codex exec` turn exited, and what it printed. */
export interface CodexTurnOutput {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** One rep's transcript file, open for appending. */
export interface RepTranscript {
  appendEvent: (event: unknown) => void;
  appendVerdict: (repVerdict: RunVerdict) => void;
}

export interface CliArgs {
  gate: string;
  skill: string;
  runs: number;
  brainDir: string;
  skillsDir: string;
  /** The host the reps run in. */
  host: EvalHost;
  /** Under Codex, "" runs Codex's default model, since Codex ignores a skill's `model:`. */
  model: string;
  /** Under Codex: a Codex home the eval may own; unset, each run gets a fresh one. */
  codexHome?: string;
  /** Under Codex: `key=value` config overrides passed to every run. */
  codexConfig: string[];
  /** Max eval reps in flight at once; 1 reproduces the old sequential behavior. */
  concurrency: number;
  /** Where each rep's full event stream and verdict are written, one JSONL file per rep; unset keeps none. */
  transcriptsDir?: string;
}

/** Shared cooldown: one throttled rep pauses new starts for every worker. */
export interface ThrottleGateLike {
  reportThrottle(backoffMs: number): void;
  waitUntilClear(): Promise<void>;
}

export interface ThrottleRetryOptions {
  gate: ThrottleGateLike;
  maxRetries?: number;
  computeBackoffMs?: (attempt: number) => number;
  onThrottle?: (attempt: number, backoffMs: number, error: unknown) => void;
}

export interface ScenarioReport {
  name: string;
  runs: number;
  passes: number;
  passRate: number;
  passed: boolean;
  /** Reps that stopped on a usage limit or found no usable login; `runs` and `passes` count the rest. */
  inconclusiveRuns: number;
  failureReasons: string[];
}
