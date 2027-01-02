/**
 * Zod schema and TypeScript types for the e2e-acceptance report that
 * muggle-do's e2e-acceptance agent produces and build-pr-section consumes.
 */

import { z } from "zod";

import type { IFailsOnBase } from "../../e2e-result/types.js";

/** What a run drove: a web page in a browser, or an app build on a simulated iOS device. */
export enum TestPlatformEnum {
  Web = "web",
  Ios = "ios",
}

// `action` is the operation verb (navigate, click, halt). `description` is the
// agent's readable account of the step — the action script's briefExplanation —
// and is what a reader can follow; optional so reports assembled before it
// existed still parse. `screenshotUrl` is the screen before the step acts;
// `afterScreenshotUrl` the screen after it, which the action script never stores:
// it is the next visual step's screenshot, or the summary step's for the last.
// A step of an unpublished run has no stored screenshot and renders as text.
const StepSchema = z.object({
  stepIndex: z.number().int().nonnegative(),
  action: z.string().min(1),
  description: z.string().min(1).optional(),
  screenshotUrl: z.string().url().optional(),
  afterScreenshotUrl: z.string().url().optional(),
});

// The app build and simulated device an iOS run drove.
const AppBuildTargetSchema = z.object({
  artifactDigest: z.string().min(1),
  deviceType: z.string().min(1),
  bundleId: z.string().min(1).optional(),
});

// The target a run drove: the URL of a web run, or the app build and device of an iOS run.
const RunTargetSchema = z.union([z.object({ url: z.string().min(1) }), AppBuildTargetSchema]);

// What every entry carries whatever its outcome. `viewUrl` is the run's own page; an entry without one says in
// `runPageUnavailableReason` why it has none (the report schema refuses an entry with neither). An entry without
// `platform` is a web run, so a report assembled before it existed parses and renders exactly as before.
const RUN_ENTRY_FIELDS = {
  runId: z.string().min(1),
  viewUrl: z.string().url().optional(),
  runPageUnavailableReason: z.string().min(1).optional(),
  platform: z.nativeEnum(TestPlatformEnum).optional(),
  target: RunTargetSchema.optional(),
  steps: z.array(StepSchema),
};

/** The verdict a run's summarizer stamps on its closing halt step (`summaryStep.structuredSummary.status`). */
export enum RunSummaryVerdictStatusEnum {
  /** The run reached its goal. */
  Success = "success",
  /** The run's evidence shows the app behaving contrary to the expected result. */
  BugDetected = "bug_detected",
  /** The goal was not reached and the evidence does not settle whether the app or the run is at fault. */
  GoalUnachievable = "goal_unachievable",
}

// The run's closing halt step, which the action script stores as `summaryStep` apart from `steps[]`. `headline`
// is `structuredSummary.summaryHeadline`, else the step's briefExplanation; `verdict` and `blockingIssues` are the
// `Verdict:` and `Blocking Issues:` lines of its comment; `screenshotUrl` is the page the run ended on.
const RecordedRunSummarySchema = z.object({
  isRecorded: z.literal(true),
  headline: z.string().min(1),
  status: z.nativeEnum(RunSummaryVerdictStatusEnum).optional(),
  verdict: z.string().min(1).optional(),
  blockingIssues: z.string().min(1).optional(),
  screenshotUrl: z.string().url().optional(),
});

// A run whose action script holds no summaryStep: it died before summarizing, and the walkthrough says so.
const MissingRunSummarySchema = z.object({
  isRecorded: z.literal(false),
});

const RunSummarySchema = z.discriminatedUnion("isRecorded", [RecordedRunSummarySchema, MissingRunSummarySchema]);

/** Why the unattended E2E repair loop left a failing case unrepaired. */
export enum RepairHoldKindEnum {
  /** An outage or usage limit outside the repo stopped the repair; it resumes on its own once the blocker clears. */
  TemporaryBlocker = "temporary-blocker",
  /** A design or product call only the PR's owner can make. */
  OwnerDecision = "owner-decision",
  /** The head spent its repair budget without a fix. */
  BudgetSpent = "budget-spent",
}

// A failing case the repair loop did not fix: its root cause and bucket, why it is not being fixed automatically
// now, and what unblocks it. The walkthrough states it on the PR, so the reason never lives only in session state.
const RepairHoldSchema = z.object({
  kind: z.nativeEnum(RepairHoldKindEnum),
  bucket: z.string().min(1),
  rootCause: z.string().min(1),
  reason: z.string().min(1),
  unblockedBy: z.string().min(1),
});

// The project short IDs of the test case (TC-42) and of the run (R-2051); optional because entities created
// before short IDs existed carry none.
const TEST_SHORT_ID_FIELDS = {
  testCaseShortId: z.string().min(1).optional(),
  replayShortId: z.string().min(1).optional(),
};

// The runSettings record the run executed under and its window size (`390×844`). One test case run at two
// records is two entries; an entry without `runSettingsId` collapses with the other runs of its test case.
const RUN_SETTINGS_FIELDS = {
  runSettingsId: z.string().min(1).optional(),
  resolutionLabel: z.string().min(1).optional(),
};

const PassedTestSchema = z.object({
  name: z.string().min(1),
  testCaseId: z.string().min(1),
  testScriptId: z.string().min(1).optional(),
  ...TEST_SHORT_ID_FIELDS,
  ...RUN_SETTINGS_FIELDS,
  ...RUN_ENTRY_FIELDS,
  status: z.literal("passed"),
  useCaseName: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  endingScreenshotUrl: z.string().url().optional(),
  endingScreenshotCaption: z.string().min(1).optional(),
  runSummary: RunSummarySchema.optional(),
});

const FailedTestSchema = z.object({
  name: z.string().min(1),
  testCaseId: z.string().min(1),
  testScriptId: z.string().min(1).optional(),
  ...TEST_SHORT_ID_FIELDS,
  ...RUN_SETTINGS_FIELDS,
  ...RUN_ENTRY_FIELDS,
  status: z.literal("failed"),
  failureStepIndex: z.number().int().nonnegative(),
  error: z.string().min(1),
  // A run of the same test case on the PR's base the author says failed too; build-pr-section verifies it before
  // the walkthrough credits it.
  baselineRunId: z.string().min(1).optional(),
  repairHold: RepairHoldSchema.optional(),
  artifactsDir: z.string().min(1).optional(),
  useCaseName: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  endingScreenshotUrl: z.string().url().optional(),
  endingScreenshotCaption: z.string().min(1).optional(),
  runSummary: RunSummarySchema.optional(),
});

// A test whose outcome cannot be classified as pass/fail: the test couldn't
// run cleanly (no replayable script existed, environment precondition was
// unmet, infra error blocked execution, etc.). The product is not implicated.
// Carries the same run identifiers as passed/failed so the dashboard link
// still works; `reason` explains why the result is inconclusive instead of
// pass/fail. `steps[]` may be empty when the run never produced action steps.
const InconclusiveTestSchema = z.object({
  name: z.string().min(1),
  testCaseId: z.string().min(1),
  testScriptId: z.string().min(1).optional(),
  ...TEST_SHORT_ID_FIELDS,
  ...RUN_SETTINGS_FIELDS,
  ...RUN_ENTRY_FIELDS,
  status: z.literal("inconclusive"),
  reason: z.string().min(1),
  repairHold: RepairHoldSchema.optional(),
  artifactsDir: z.string().min(1).optional(),
  useCaseName: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  endingScreenshotUrl: z.string().url().optional(),
  endingScreenshotCaption: z.string().min(1).optional(),
  runSummary: RunSummarySchema.optional(),
});

const TestResultSchema = z.discriminatedUnion("status", [
  PassedTestSchema,
  FailedTestSchema,
  InconclusiveTestSchema,
]);

// An area the run did not test because its Muggle Test project is still an open decision. It never fails the
// walkthrough: the decision comment beside it carries the question.
const SkippedAreaSchema = z.object({
  area: z.string().min(1),
  ring: z.string().min(1),
  reason: z.string().min(1),
});

export const E2eReportSchema = z
  .object({
    projectId: z.string().min(1),
    tests: z.array(TestResultSchema),
    skippedAreas: z.array(SkippedAreaSchema).optional(),
  })
  .superRefine((report, refinement) => {
    report.tests.forEach((test, testIndex) => {
      if (!test.viewUrl && !test.runPageUnavailableReason) {
        refinement.addIssue({
          code: "custom",
          path: ["tests", testIndex, "viewUrl"],
          message: "An entry without a run page must say why in runPageUnavailableReason",
        });
      }
      // A published web run always stored its step screenshots; a missing one is a broken report, not a text step.
      if ((test.platform ?? TestPlatformEnum.Web) === TestPlatformEnum.Web && test.viewUrl) {
        test.steps.forEach((step, stepIndex) => {
          if (!step.screenshotUrl) {
            refinement.addIssue({
              code: "custom",
              path: ["tests", testIndex, "steps", stepIndex, "screenshotUrl"],
              message: "A published web run's step carries its screenshot",
            });
          }
        });
      }
    });
  });

export type PassedTest = z.infer<typeof PassedTestSchema>;
/**
 * A failed test. `failsOnBase` is outside the schema, so parsing strips it from any input report: only
 * build-pr-section's baseline verification sets it.
 */
export type FailedTest = z.infer<typeof FailedTestSchema> & { failsOnBase?: IFailsOnBase };
export type InconclusiveTest = z.infer<typeof InconclusiveTestSchema>;
export type TestResult = PassedTest | FailedTest | InconclusiveTest;
export type E2eReport = Omit<z.infer<typeof E2eReportSchema>, "tests"> & { tests: TestResult[] };
export type Step = z.infer<typeof StepSchema>;
/** The run's closing halt step, or the record that the run never summarized. */
export type RunSummary = z.infer<typeof RunSummarySchema>;
/** A failing case the repair loop left unrepaired, with why and what unblocks it. */
export type RepairHold = z.infer<typeof RepairHoldSchema>;
/** An area left untested while its project decision is open. */
export type SkippedArea = z.infer<typeof SkippedAreaSchema>;
/** A halt step the run recorded. */
export type RecordedRunSummary = z.infer<typeof RecordedRunSummarySchema>;

/** The fields of a local run result that baseline verification reads. */
export interface IBaselineRunRecord {
  id: string;
  status: string;
  cloudTestCaseId: string;
  cloudRunSettingsId?: string;
  viewUrl?: string;
  localExecutionContext?: { servedStack?: Array<{ headSha: string }>; studioBuild?: { commitSha: string } };
}

/** What baseline verification reads the world through; tests inject their own. */
export interface IBaselineVerificationDeps {
  /** Any directory inside the PR's checkout. */
  cwd: string;
  /** Branch the PR merges into; the remote's default branch when omitted. */
  baseBranch?: string;
  /** Trimmed stdout, or null when git exits non-zero. */
  runGit: (args: string[], cwd: string) => Promise<string | null>;
  readRunResult: (runId: string) => IBaselineRunRecord | undefined;
  stderrWrite: (text: string) => boolean;
}

/** The base commits a baseline must have served: from the PR's fork point through the base tip, both included. */
export interface IBaseRange {
  mergeBaseSha: string;
  baseTipSha: string;
}

/** Whether a cited baseline holds, with what the walkthrough credits or why it refused. */
export type BaselineJudgment =
  | { isCredited: true; failsOnBase: IFailsOnBase }
  | { isCredited: false; refusalReason: string };

/**
 * How much of each step's screenshots a test's details carry. The overflow comment steps down this ladder when a
 * richer rendering would exceed GitHub's comment size cap.
 */
export enum StepScreenshotDetailEnum {
  /** Before and after, side by side. */
  BeforeAndAfter = "before-and-after",
  /** The page before each step only. */
  BeforeOnly = "before-only",
  /** Step text only; the ending screen still shows. */
  None = "none",
}
