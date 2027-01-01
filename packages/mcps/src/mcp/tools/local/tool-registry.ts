/**
 * Tool registry for local E2E execution (historical path: local-qa).
 * Manages the minimal set of local execution tools.
 *
 * All entity management (projects, use cases, test cases, secrets) happens via muggle-remote-* cloud tools.
 * Local tools only handle status, execution, and results — the studio publishes runs to the cloud during execution.
 */

import * as fs from "node:fs";
import * as path from "node:path";

import { buildDashboardUrl, DashboardPage } from "../../../shared/dashboard-link/index.js";
import { resolveEffectiveAuthStatusAsync } from "../../../shared/auth.js";
import { getLogger } from "../../../shared/logger.js";
import type { ToolProgressReporter } from "../../../shared/types.js";
import { TEST_CASE_LIMIT_GUIDANCE } from "../../../shared/test-case-limit-constants.js";
import { readRunView, renderRunViewText, RunViewError } from "../../local/services/run-view/index.js";
import {
  IOS_RUN_VIEW_OUTCOME_MESSAGES,
  IosRunViewOpenOutcomeEnum,
  openIosRunViewAsync,
} from "../../local/services/ios-run-view/index.js";
import { EventName, Outcome, ToolSurface, track } from "@muggleai/telemetry";
import type { IMcpToolResult, ILocalMcpTool } from "../../local/types/index.js";
import {
  EmptyInputSchema,
  ListSessionsInputSchema,
  ExecuteTestGenerationInputSchema,
  ExecuteReplayInputSchema,
  CancelExecutionInputSchema,
  RunResultListInputSchema,
  RunResultGetInputSchema,
  RunStepsGetInputSchema,
  TestScriptListInputSchema,
  TestScriptGetInputSchema,
  PreferencesResetInputSchema,
  PreferencesSetInputSchema,
  LastProjectGetInputSchema,
  LastProjectSetInputSchema,
  LastProjectClearInputSchema,
  LastHostGetInputSchema,
  LastHostSetInputSchema,
  LastHostClearInputSchema,
  SkillTelemetryEmitInputSchema,
  EventTelemetryEmitInputSchema,
  BugReportContextGetInputSchema,
  TasteSignalAppendInputSchema,
  TasteSignalListInputSchema,
  TasteSignalClearInputSchema,
  TasteProfileGetInputSchema,
  TasteProfileSetInputSchema,
  TasteProfileClearInputSchema,
  TasteApplicationRecordInputSchema,
  TasteComparisonRecordInputSchema,
  TasteDisciplineCreateInputSchema,
  TasteDisciplineDeleteInputSchema,
  TasteDisciplineListInputSchema,
  TasteDisciplineRenameInputSchema,
  GmailGrantAccessTokenInputSchema,
  IosRunViewOpenInputSchema,
  FailureEventType,
  WorkflowEventType,
} from "../../local/contracts/index.js";
import { GmailAccessTokenStatus, resolveGmailAccessToken } from "../../../shared/gmail/index.js";
import {
  FAILURE_EVENTS_FILE_NAME,
  TELEMETRY_DIR_NAME,
  WORKFLOW_EVENTS_FILE_NAME,
} from "../../../shared/telemetry-event-log-constants.js";
import { DEFAULT_PREFERENCES } from "../../../shared/preferences-constants.js";
import { resetPreference, writePreferences } from "../../../shared/preferences-service.js";
import type { PreferenceKey } from "../../../shared/preferences-types.js";
import {
  readLastProject,
  writeLastProject,
  clearLastProject,
  LAST_PROJECT_FILE_NAME,
} from "../../../shared/last-project.js";
import {
  readLastHost,
  writeLastHost,
  clearLastHost,
  LAST_HOST_FILE_NAME,
} from "../../../shared/last-host.js";
import { MUGGLE_HOME_DISPLAY_DIR } from "../../../shared/cwd-keyed-cache-constants.js";
import {
  EXECUTE_TEST_GENERATION_TOOL_NAME,
  GMAIL_GRANT_ACCESS_TOKEN_TOOL_NAME,
  IOS_RUN_VIEW_OPEN_TOOL_NAME,
  TASTE_APPLICATION_RECORD_TOOL_NAME,
  TASTE_COMPARISON_RECORD_TOOL_NAME,
  TASTE_DISCIPLINE_CREATE_TOOL_NAME,
  TASTE_DISCIPLINE_DELETE_TOOL_NAME,
  TASTE_DISCIPLINE_LIST_TOOL_NAME,
  TASTE_DISCIPLINE_RENAME_TOOL_NAME,
} from "./tool-name-constants.js";
import {
  appendTasteSignal,
  clearLocalTasteProfile,
  createLocalTasteCustomDiscipline,
  deleteLocalTasteCustomDiscipline,
  editLocalTasteCustomDiscipline,
  isKnownTasteDiscipline,
  listLocalTasteCustomDisciplines,
  deleteTasteSignalsOfKind,
  countSectionCharacters,
  filterTasteProfileByDisciplines,
  commitLocalTasteProfileWrite,
  describeTasteWriteRefusal,
  getLocalTasteProfileOverview,
  getTasteContextPath,
  getTasteProfilePath,
  getTasteSignalJournalPath,
  isTasteComparisonReportPresent,
  listNewLocalTasteSignals,
  listTasteSignals,
  planLocalTasteProfileWrite,
  recordLocalTasteApplication,
  recordLocalTasteBuildOverflow,
  recordLocalTasteComparison,
  resolveLocalTasteContext,
  TASTE_COMPARISON_REPORTS_DIR_NAME,
  TASTE_COMPARISON_SITUATION_CEILING,
  TASTE_CONTEXT_FILE_NAME,
  TASTE_CUSTOM_DISCIPLINES_FILE_NAME,
  TASTE_DIR_NAME,
  TASTE_EFFECT_DIR_NAME,
  TASTE_PROFILE_FILE_NAME,
  TASTE_PROFILE_VIEW_FILE_NAME,
  TASTE_EVIDENCE_EXCERPT_MAX_CHARACTERS,
  TASTE_ROW_SCOPE_MAX_WORDS,
  TASTE_ROW_STATEMENT_MAX_WORDS,
  TASTE_ROW_VAGUE_TERMS,
  TASTE_SECTION_CHARACTER_BUDGET,
  TASTE_SIGNAL_JOURNAL_FILE_NAME,
  TasteProfileWriteError,
  type ITasteCustomDisciplineChange,
  type ITasteProfileOverview,
  type TasteDisciplineId,
} from "../../../shared/taste-profile/index.js";
import {
  cancelExecution,
  collectBugReportClientContext,
  executeReplay,
  executeTestGeneration,
  findRegeneratingTestCaseAsync,
  findRunCheckoutRefusal,
  REGENERATES_EACH_RUN_EXPLANATIONS,
  getStorageService,
  getRunResultStorageService,
  recordTelemetryEvent,
} from "../../local/services/index.js";
import {
  findRunStackRefusal,
  findStackChangedDuringRun,
  readServedStack,
  recordServedStack,
  runUnderStackLease,
} from "../../local/services/run-stack-gate.js";
import { resolveElectronBrowserVisibilityFromPreferences } from "../../local/services/electron-browser-visibility.js";
import { isIosRunResult } from "../../local/services/ios-run-wording.js";
import { findUnreachableLocalUrlAsync } from "../../local/services/local-url-probe.js";
import {
  INTERACTIVE_MODE_TOOL_GUIDANCE,
  USER_HANDOVER_TOOL_GUIDANCE,
} from "../../local/services/studio-user-handover-constants.js";
import { formatElectronBrowserVisibilityLine } from "./electron-browser-visibility-line.js";
import { formatLlmTierLine } from "./llm-tier-line.js";
import { IOS_RUN_TYPE_LABEL } from "./ios-run-outcome-lines-constants.js";
import { formatRunFailureFactLines, resolveLocalRunFailureFacts } from "./run-failure-facts.js";
import { formatRunOutcomeLines } from "./run-outcome-lines.js";
import { createUserHandoverProgressListener, formatRunUserHandoverLine } from "./user-handover-line.js";
import { formatRunCheckoutRefusal } from "./run-checkout-refusal.js";
import { formatRunStackRefusal, formatStackChangedDuringRun } from "./run-stack-refusal.js";
import { secretEntryRequestTool, secretSafeListTool, secretSafeRemoveTool } from "./secret-entry-tools.js";
import { executeIosRunTool, testPreflightTool } from "./ios-local-run-tools.js";
import { runHandoverRespondTool, runWaitTool } from "./run-handover-tools.js";
import { createFirstRunWaitSignal } from "./first-run-wait-signal.js";
import { reportWaitingRunAsync } from "./run-report.js";

/**
 * Create a child logger for correlation.
 */
function createChildLogger(correlationId: string) {
  const logger = getLogger();
  return {
    info: (msg: string, meta?: Record<string, unknown>) => logger.info(msg, { ...meta, correlationId: correlationId }),
    error: (msg: string, meta?: Record<string, unknown>) => logger.error(msg, { ...meta, correlationId: correlationId }),
    warn: (msg: string, meta?: Record<string, unknown>) => logger.warn(msg, { ...meta, correlationId: correlationId }),
    debug: (msg: string, meta?: Record<string, unknown>) => logger.debug(msg, { ...meta, correlationId: correlationId }),
  };
}


const checkStatusTool: ILocalMcpTool = {
  name: "muggle-local-check-status",
  description: "Check the status of Muggle Test Local. This verifies the connection to web-service and shows current session information.",
  inputSchema: EmptyInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-check-status");

    const storageService = getStorageService();
    const authStatus = await resolveEffectiveAuthStatusAsync();

    const content = [
      "## Muggle Test Local Status",
      "",
      `**Data Directory:** ${storageService.getDataDir()}`,
      `**Sessions Directory:** ${storageService.getSessionsDir()}`,
      "",
      "### Authentication",
      `**Authenticated:** ${authStatus.authenticated ? "Yes" : "No"}`,
      `**Credential Source:** ${authStatus.credentialSource}`,
      authStatus.email ? `**Email:** ${authStatus.email}` : "",
      authStatus.expiresAt ? `**Expires:** ${authStatus.expiresAt}` : "",
    ].filter(Boolean).join("\n");

    return { content: content, isError: false };
  },
};

const listSessionsTool: ILocalMcpTool = {
  name: "muggle-local-list-sessions",
  description: "List all stored testing sessions. Shows session IDs, status, and metadata for each session.",
  inputSchema: ListSessionsInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-list-sessions");

    const input = ListSessionsInputSchema.parse(ctx.input);
    const storageService = getStorageService();
    const sessions = storageService.listSessionsWithMetadata();
    const limit = input.limit ?? 10;
    const limited = sessions.slice(0, limit);

    if (limited.length === 0) {
      return { content: "No sessions found.", isError: false, data: { sessions: [] } };
    }

    const lines = limited.map((s) => {
      return `- **${s.sessionId}** - ${s.status} - ${s.targetUrl} (${s.stepsCount ?? 0} steps)`;
    });

    const content = [
      "## Sessions",
      "",
      ...lines,
      "",
      sessions.length > limit ? `Showing ${limit} of ${sessions.length} sessions.` : "",
    ].filter(Boolean).join("\n");

    return { content: content, isError: false, data: { sessions: limited } };
  },
};


const runResultListTool: ILocalMcpTool = {
  name: "muggle-local-run-result-list",
  description: "List run results (test generation and replay history), optionally filtered by cloud test case ID.",
  inputSchema: RunResultListInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-run-result-list");

    const input = RunResultListInputSchema.parse(ctx.input);
    const storage = getRunResultStorageService();
    let results = storage.listRunResults();

    if (input.cloudTestCaseId) {
      results = results.filter((r) => r.cloudTestCaseId === input.cloudTestCaseId);
    }

    const limit = input.limit ?? 20;
    results = results.slice(0, limit);

    if (results.length === 0) {
      return { content: "No run results found.", isError: false, data: { results: [] } };
    }

    const lines = results.map((r) => {
      const userHandoverLine = formatRunUserHandoverLine(r);
      const runLine = `- **${r.id}** - ${isIosRunResult(r) ? IOS_RUN_TYPE_LABEL : r.runType} - ${r.status} (${r.executionTimeMs ?? 0}ms)`;
      return userHandoverLine ? `${runLine} - ${userHandoverLine}` : runLine;
    });

    const content = ["## Run Results", "", ...lines].join("\n");

    return { content: content, isError: false, data: { results: results } };
  },
};

const runStepsGetTool: ILocalMcpTool = {
  name: "muggle-local-run-steps-get",
  description:
    "Read a local run's steps beside the frames they produced, so the run's own verdict can be shown against its own evidence. Returns the ordered steps (action, the agent's explanation, screenshot path) plus the run's status and closing verdict. Takes a run id or a unique prefix; omit it for the most recent run. Read-only — it never modifies a session. Reach for this after a failed local run instead of parsing action-script.json by hand.",
  inputSchema: RunStepsGetInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-run-steps-get");

    const input = RunStepsGetInputSchema.parse(ctx.input);

    try {
      const runView = readRunView(input.runId);
      // The frames cannot travel through this surface, so the offer to render them is left to the
      // CLI; a caller here already has the paths and can present them itself.
      return {
        content: renderRunViewText(runView, { includeHtmlOffer: false }),
        isError: false,
        data: { run: runView },
      };
    } catch (error) {
      if (error instanceof RunViewError) {
        return { content: error.message, isError: true };
      }
      throw error;
    }
  },
};

const runResultGetTool: ILocalMcpTool = {
  name: "muggle-local-run-result-get",
  description: "Get detailed information about a run result including screenshots and action script output.",
  inputSchema: RunResultGetInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-run-result-get");

    const input = RunResultGetInputSchema.parse(ctx.input);
    const storage = getRunResultStorageService();
    const storedRunResult = storage.getRunResult(input.runId);

    if (!storedRunResult) {
      return { content: `Run result not found: ${input.runId}`, isError: true };
    }

    // An unpublished run has no page of its own; its test case's script details are the closest one.
    const fallbackDashboardUrl = storedRunResult.viewUrl || isIosRunResult(storedRunResult)
      ? undefined
      : buildDashboardUrl({
          page: DashboardPage.ScriptDetails,
          projectId: storedRunResult.projectId,
          testCaseId: storedRunResult.cloudTestCaseId,
        });

    const failureFacts = resolveLocalRunFailureFacts(storedRunResult);

    const contentParts = [
      "## Run Result Details",
      "",
      `**ID:** ${storedRunResult.id}`,
      `**Type:** ${isIosRunResult(storedRunResult) ? IOS_RUN_TYPE_LABEL : storedRunResult.runType}`,
      `**Status:** ${storedRunResult.status}`,
      ...formatRunOutcomeLines(storedRunResult),
      ...formatRunFailureFactLines(failureFacts),
      formatRunUserHandoverLine(storedRunResult),
      isIosRunResult(storedRunResult) && storedRunResult.cloudTestCaseId === undefined
        ? ""
        : `**Cloud Test Case:** ${storedRunResult.cloudTestCaseId}`,
      `**Duration:** ${storedRunResult.executionTimeMs ?? 0}ms`,
      storedRunResult.errorMessage ? `**Error:** ${storedRunResult.errorMessage}` : "",
      // The studio publishes the run during execution; these are its returned cloud refs.
      formatViewUrlLine(storedRunResult.viewUrl) || (fallbackDashboardUrl ? `**Dashboard:** ${fallbackDashboardUrl}` : ""),
      storedRunResult.cloudTestScriptId ? `**Cloud Test Script ID:** ${storedRunResult.cloudTestScriptId}` : "",
      storedRunResult.cloudActionScriptId ? `**Cloud Action Script ID:** ${storedRunResult.cloudActionScriptId}` : "",
      storedRunResult.cloudRunSettingsId ? `**Cloud Run Settings ID:** ${storedRunResult.cloudRunSettingsId}` : "",
    ];

    let testScriptSteps: number | undefined;
    if (storedRunResult.testScriptId) {
      const testScript = storage.getTestScript(storedRunResult.testScriptId);
      testScriptSteps = testScript?.actionScript?.length;
    }

    if (storedRunResult.artifactsDir && fs.existsSync(storedRunResult.artifactsDir)) {
      contentParts.push(
        "",
        "### Artifacts (view action script + screenshots)",
        "",
        `**Location:** \`${storedRunResult.artifactsDir}\``,
        "",
      );

      const actionScriptPath = path.join(storedRunResult.artifactsDir, "action-script.json");
      const resultsMdPath = path.join(storedRunResult.artifactsDir, "results.md");
      const screenshotsDir = path.join(storedRunResult.artifactsDir, "screenshots");
      const stdoutLogPath = path.join(storedRunResult.artifactsDir, "stdout.log");
      const stderrLogPath = path.join(storedRunResult.artifactsDir, "stderr.log");

      const artifactItems: string[] = [];
      if (fs.existsSync(actionScriptPath)) {
        artifactItems.push("- `action-script.json` — generated test steps");
      }
      if (fs.existsSync(resultsMdPath)) {
        artifactItems.push("- `results.md` — step-by-step report with screenshot links");
      }
      if (fs.existsSync(screenshotsDir)) {
        const screenshots = fs.readdirSync(screenshotsDir).filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f));
        artifactItems.push(`- \`screenshots/\` — ${screenshots.length} image(s)`);
      }
      if (fs.existsSync(stdoutLogPath)) {
        artifactItems.push("- `stdout.log` — electron-app stdout output");
      }
      if (fs.existsSync(stderrLogPath)) {
        artifactItems.push("- `stderr.log` — electron-app stderr output");
      }
      if (artifactItems.length > 0) {
        contentParts.push(artifactItems.join("\n"), "");
      }
    }

    contentParts.push(
      "",
      "### Ending state",
      "",
      `- **Status:** ${storedRunResult.status}`,
      `- **Duration:** ${storedRunResult.executionTimeMs ?? 0}ms`,
      testScriptSteps !== undefined ? `- **Steps generated:** ${testScriptSteps}` : "",
      storedRunResult.artifactsDir ? `- **Artifacts path:** \`${storedRunResult.artifactsDir}\`` : "",
    );

    const content = contentParts.filter(Boolean).join("\n");

    return {
      content: content,
      isError: false,
      // The failure facts sit beside the stored fields under the names the cloud upload takes them by.
      data: {
        ...storedRunResult,
        ...failureFacts,
        ...(fallbackDashboardUrl && { dashboardUrl: fallbackDashboardUrl }),
      },
    };
  },
};


const testScriptListTool: ILocalMcpTool = {
  name: "muggle-local-test-script-list",
  description: "List locally generated test scripts, optionally filtered by cloud test case ID.",
  inputSchema: TestScriptListInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-test-script-list");

    const input = TestScriptListInputSchema.parse(ctx.input);
    const storage = getRunResultStorageService();
    let scripts = storage.listTestScripts();

    if (input.cloudTestCaseId) {
      scripts = scripts.filter((s) => s.cloudTestCaseId === input.cloudTestCaseId);
    }

    if (scripts.length === 0) {
      return { content: "No test scripts found.", isError: false, data: { testScripts: [] } };
    }

    const lines = scripts.map((ts) => `- **${ts.name}** (${ts.id}) - ${ts.status}`);
    const content = ["## Test Scripts", "", ...lines].join("\n");

    return { content: content, isError: false, data: { testScripts: scripts } };
  },
};

const testScriptGetTool: ILocalMcpTool = {
  name: "muggle-local-test-script-get",
  description: "Get details of a locally generated test script including action script steps.",
  inputSchema: TestScriptGetInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-test-script-get");

    const input = TestScriptGetInputSchema.parse(ctx.input);
    const storage = getRunResultStorageService();
    const testScript = storage.getTestScript(input.testScriptId);

    if (!testScript) {
      return { content: `Test script not found: ${input.testScriptId}`, isError: true };
    }

    const content = [
      "## Test Script Details",
      "",
      `**ID:** ${testScript.id}`,
      `**Name:** ${testScript.name}`,
      `**URL:** ${testScript.url}`,
      `**Status:** ${testScript.status}`,
      testScript.goal ? `**Goal:** ${testScript.goal}` : "",
      testScript.actionScript ? `**Steps:** ${testScript.actionScript.length}` : "",
    ].filter(Boolean).join("\n");

    return { content: content, isError: false, data: testScript };
  },
};


function formatViewUrlLine(viewUrl: string | undefined): string {
  return viewUrl ? `**View URL:** ${viewUrl}` : "";
}

// The studio publishes each run while it executes, so its dashboard link is
// known by the time the verdict prints; the PR progress hook links each row to it.
function formatRunViewUrlLine(runId: string): string {
  return formatViewUrlLine(getRunResultStorageService().getRunResult(runId)?.viewUrl);
}

function formatRunUserHandoverReportLine(runId: string): string {
  const storedRunResult = getRunResultStorageService().getRunResult(runId);
  return storedRunResult ? formatRunUserHandoverLine(storedRunResult) : "";
}


const executeTestGenerationTool: ILocalMcpTool = {
  name: EXECUTE_TEST_GENERATION_TOOL_NAME,
  description: `Generate an end-to-end (E2E) acceptance test script by launching a real browser against your web app. The browser navigates your app, executes the test case steps (like signing up, filling forms, clicking through flows), and produces a replayable test script with screenshots. Use this to create new browser tests for any user flow. Requires a test case (from muggle-remote-test-case-get) and a localhost URL. ${TEST_CASE_LIMIT_GUIDANCE} Launches an Electron browser — the user's showElectronBrowser preference decides whether its window shows when set to always or never; under ask it defaults to a visible window and showUi: false runs it headless. ${USER_HANDOVER_TOOL_GUIDANCE} ${INTERACTIVE_MODE_TOOL_GUIDANCE}`,
  inputSchema: ExecuteTestGenerationInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-execute-test-generation");

    const input = ExecuteTestGenerationInputSchema.parse(ctx.input);

    const browserVisibility = resolveElectronBrowserVisibilityFromPreferences({ requestedShowUi: input.showUi });
    if (browserVisibility.isCallerOverridden) {
      logger.warn("showElectronBrowser preference overrode the caller's showUi", { ...browserVisibility });
    }

    const checkoutRefusal = await findRunCheckoutRefusal({
      cwd: input.cwd,
      localUrl: input.localUrl,
      baseBranch: input.baseBranch,
    });
    if (checkoutRefusal) {
      logger.warn("Test generation refused: stale checkout", { verdict: checkoutRefusal.verdict, cwd: input.cwd });
      return { content: formatRunCheckoutRefusal(checkoutRefusal, input.cwd), isError: true, data: checkoutRefusal };
    }

    const stackRefusal = await findRunStackRefusal({ cwd: input.cwd, localUrl: input.localUrl });
    if (stackRefusal) {
      logger.warn("Test generation refused: service stack", { verdict: stackRefusal.verdict, cwd: input.cwd });
      return { content: formatRunStackRefusal(stackRefusal, input.cwd), isError: true, data: stackRefusal };
    }

    const unreachableTargetMessage = await findUnreachableLocalUrlAsync({ localUrl: input.localUrl });
    if (unreachableTargetMessage) {
      logger.warn("Test generation refused: target not responding", { localUrl: input.localUrl });
      return { content: unreachableTargetMessage, isError: true };
    }

    const servedStack = await readServedStack({ cwd: input.cwd, localUrl: input.localUrl });
    const firstRunWait = createFirstRunWaitSignal({
      isInteractive: input.interactive === true,
      onUserHandover: createUserHandoverProgressListener(ctx.reportProgress),
    });
    try {
      const generationRunPromise = runUnderStackLease({
        cwd: input.cwd,
        localUrl: input.localUrl,
        execute: () =>
          executeTestGeneration({
            testCase: input.testCase,
            localUrl: input.localUrl,
            cwd: input.cwd,
            mutations: input.mutations,
            timeoutMs: input.timeoutMs,
            showUi: browserVisibility.isBrowserShown,
            freshSession: input.freshSession,
            displayResolution: input.displayResolution,
            runSettingsId: input.runSettingsId,
            isLightMode: input.lightMode,
            priority: input.priority,
            safeRefs: input.safeRefs,
            userHandoverTimeoutSeconds: input.userHandoverTimeoutSeconds,
            isInteractive: input.interactive,
            onUserHandover: firstRunWait.onUserHandover,
          }),
      });
      const finishGenerationReport = async (generationRun: Awaited<typeof generationRunPromise>) => {
        const content = [
          "## Test Generation " + (generationRun.status === "passed" ? "Successful" : "Failed"),
          "",
          `**Run ID:** ${generationRun.id}`,
          `**Test Script ID:** ${generationRun.testScriptId}`,
          `**Status:** ${generationRun.status}`,
          `**Duration:** ${generationRun.executionTimeMs}ms`,
          formatLlmTierLine(input.lightMode),
          ...formatRunOutcomeLines(getRunResultStorageService().getRunResult(generationRun.id)),
          formatRunViewUrlLine(generationRun.id),
          formatRunUserHandoverReportLine(generationRun.id),
          formatElectronBrowserVisibilityLine(browserVisibility),
          generationRun.errorMessage ? `**Error:** ${generationRun.errorMessage}` : "",
        ].filter(Boolean).join("\n");

        const stackChange = await findStackChangedDuringRun({ cwd: input.cwd, localUrl: input.localUrl });
        recordServedStack({ runId: generationRun.id, servedStack: servedStack, stackChange: stackChange });
        const reportedContent = stackChange ? content + formatStackChangedDuringRun(stackChange) : content;

        return {
          content: reportedContent,
          isError: generationRun.status !== "passed",
          data: generationRun,
        };
      };
      const firstWaitRunId = await firstRunWait.raceRunAsync(generationRunPromise);
      if (firstWaitRunId === null) return await finishGenerationReport(await generationRunPromise);
      // The run goes on after the call returns; its end still records the stack it was served by.
      void generationRunPromise.then(finishGenerationReport).catch((error: unknown) => {
        logger.error("Test generation failed after returning at a wait", { error: error instanceof Error ? error.message : String(error) });
      });
      return {
        content: await reportWaitingRunAsync({ runId: firstWaitRunId, requestHostForm: ctx.requestHostForm }),
        isError: false,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error("Test generation failed", { error: errorMessage });
      return { content: `Test generation failed: ${errorMessage}`, isError: true };
    }
  },
};

const executeReplayTool: ILocalMcpTool = {
  name: "muggle-local-execute-replay",
  description: `Replay an existing E2E acceptance test script in a real browser to verify your app still works correctly — use this for regression testing after code changes. The browser executes each saved step and captures screenshots so you can see what happened. Requires: (1) test script metadata from muggle-remote-test-script-get, (2) actionScript content from muggle-remote-action-script-get using the testScript.actionScriptId, (3) testCaseDescription, the description from muggle-remote-test-case-get, and (4) a localhost URL. ${TEST_CASE_LIMIT_GUIDANCE} Launches an Electron browser — the user's showElectronBrowser preference decides whether its window shows when set to always or never; under ask it defaults to a visible window and showUi: false runs it headless. ${USER_HANDOVER_TOOL_GUIDANCE} ${INTERACTIVE_MODE_TOOL_GUIDANCE}`,
  inputSchema: ExecuteReplayInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-execute-replay");

    const input = ExecuteReplayInputSchema.parse(ctx.input);

    const browserVisibility = resolveElectronBrowserVisibilityFromPreferences({ requestedShowUi: input.showUi });
    if (browserVisibility.isCallerOverridden) {
      logger.warn("showElectronBrowser preference overrode the caller's showUi", { ...browserVisibility });
    }

    const checkoutRefusal = await findRunCheckoutRefusal({
      cwd: input.cwd,
      localUrl: input.localUrl,
      baseBranch: input.baseBranch,
    });
    if (checkoutRefusal) {
      logger.warn("Test replay refused: stale checkout", { verdict: checkoutRefusal.verdict, cwd: input.cwd });
      return { content: formatRunCheckoutRefusal(checkoutRefusal, input.cwd), isError: true, data: checkoutRefusal };
    }

    const stackRefusal = await findRunStackRefusal({ cwd: input.cwd, localUrl: input.localUrl });
    if (stackRefusal) {
      logger.warn("Test replay refused: service stack", { verdict: stackRefusal.verdict, cwd: input.cwd });
      return { content: formatRunStackRefusal(stackRefusal, input.cwd), isError: true, data: stackRefusal };
    }

    const unreachableTargetMessage = await findUnreachableLocalUrlAsync({ localUrl: input.localUrl });
    if (unreachableTargetMessage) {
      logger.warn("Test replay refused: target not responding", { localUrl: input.localUrl });
      return { content: unreachableTargetMessage, isError: true };
    }

    // The backend decides which test cases cannot be replayed; such a replay request generates instead.
    const regeneratingTestCase = await findRegeneratingTestCaseAsync({
      testCaseId: input.testScript.testCaseId,
      correlationId: ctx.correlationId,
    });
    const servedStack = await readServedStack({ cwd: input.cwd, localUrl: input.localUrl });
    const firstRunWait = createFirstRunWaitSignal({
      isInteractive: input.interactive === true,
      onUserHandover: createUserHandoverProgressListener(ctx.reportProgress),
    });
    const onUserHandover = firstRunWait.onUserHandover;
    try {
      const replayRunPromise = runUnderStackLease({
        cwd: input.cwd,
        localUrl: input.localUrl,
        execute: () =>
          regeneratingTestCase
            ? executeTestGeneration({
                testCase: regeneratingTestCase.testCase,
                localUrl: input.localUrl,
                cwd: input.cwd,
                mutations: input.mutations,
                timeoutMs: input.timeoutMs,
                showUi: browserVisibility.isBrowserShown,
                freshSession: input.freshSession,
                displayResolution: input.displayResolution,
                runSettingsId: input.testScript.runSettingsId,
                isLightMode: input.lightMode,
                priority: input.priority,
                safeRefs: input.safeRefs,
                userHandoverTimeoutSeconds: input.userHandoverTimeoutSeconds,
                isInteractive: input.interactive,
                    onUserHandover: onUserHandover,
              })
            : executeReplay({
                testScript: input.testScript,
                actionScript: input.actionScript,
                testCaseDescription: input.testCaseDescription,
                localUrl: input.localUrl,
                cwd: input.cwd,
                mutations: input.mutations,
                timeoutMs: input.timeoutMs,
                showUi: browserVisibility.isBrowserShown,
                freshSession: input.freshSession,
                pinnedAccount: input.pinnedAccount,
                displayResolution: input.displayResolution,
                isLightMode: input.lightMode,
                priority: input.priority,
                safeRefs: input.safeRefs,
                userHandoverTimeoutSeconds: input.userHandoverTimeoutSeconds,
                isInteractive: input.interactive,
                    onUserHandover: onUserHandover,
              })
      });
      const finishReplayReport = async (replayRun: Awaited<typeof replayRunPromise>) => {
        const content = [
          "## Test Replay " + (replayRun.status === "passed" ? "Successful" : "Failed"),
          "",
          `**Run ID:** ${replayRun.id}`,
          `**Test Script ID:** ${replayRun.testScriptId}`,
          `**Status:** ${replayRun.status}`,
          regeneratingTestCase
            ? `**Run method:** generation — ${REGENERATES_EACH_RUN_EXPLANATIONS[regeneratingTestCase.regeneratesEachRunReason]}`
            : "",
          `**Duration:** ${replayRun.executionTimeMs}ms`,
          formatLlmTierLine(input.lightMode),
          ...formatRunOutcomeLines(getRunResultStorageService().getRunResult(replayRun.id)),
          formatRunViewUrlLine(replayRun.id),
          formatRunUserHandoverReportLine(replayRun.id),
          formatElectronBrowserVisibilityLine(browserVisibility),
          replayRun.errorMessage ? `**Error:** ${replayRun.errorMessage}` : "",
        ].filter(Boolean).join("\n");

        const stackChange = await findStackChangedDuringRun({ cwd: input.cwd, localUrl: input.localUrl });
        recordServedStack({ runId: replayRun.id, servedStack: servedStack, stackChange: stackChange });
        const reportedContent = stackChange ? content + formatStackChangedDuringRun(stackChange) : content;

        return {
          content: reportedContent,
          isError: replayRun.status !== "passed",
          data: replayRun,
        };
      };
      const firstWaitRunId = await firstRunWait.raceRunAsync(replayRunPromise);
      if (firstWaitRunId === null) return await finishReplayReport(await replayRunPromise);
      // The run goes on after the call returns; its end still records the stack it was served by.
      void replayRunPromise.then(finishReplayReport).catch((error: unknown) => {
        logger.error("Test replay failed after returning at a wait", { error: error instanceof Error ? error.message : String(error) });
      });
      return {
        content: await reportWaitingRunAsync({ runId: firstWaitRunId, requestHostForm: ctx.requestHostForm }),
        isError: false,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error("Test replay failed", { error: errorMessage });
      return { content: `Test replay failed: ${errorMessage}`, isError: true };
    }
  },
};

const cancelExecutionTool: ILocalMcpTool = {
  name: "muggle-local-cancel-execution",
  description: "Cancel an active test generation or replay execution.",
  inputSchema: CancelExecutionInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-cancel-execution");

    const input = CancelExecutionInputSchema.parse(ctx.input);

    const cancelled = cancelExecution({ runId: input.runId });

    if (cancelled) {
      return { content: `Execution cancelled: ${input.runId}`, isError: false };
    }

    return { content: `No active execution found with ID: ${input.runId}`, isError: true };
  },
};

const iosRunViewOpenTool: ILocalMcpTool = {
  name: IOS_RUN_VIEW_OPEN_TOOL_NAME,
  description:
    "Open Muggle AI Studio's iOS run view: the simulator screen streaming live from the Mac pool host, each step as it happens, and the verdict at the end. Pass the runId of a run created with liveView on; omit it to open the view's start panel (pick a zipped build, enter a task, start). Studio stays open after the call; poll muggle-remote-ios-run-get for the verdict.",
  inputSchema: IosRunViewOpenInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info(`Executing ${IOS_RUN_VIEW_OPEN_TOOL_NAME}`);

    const input = IosRunViewOpenInputSchema.parse(ctx.input);
    const opened = await openIosRunViewAsync({
      runId: input.runId,
      projectId: input.projectId,
      requestedShowUi: input.showUi,
    });
    return {
      content: IOS_RUN_VIEW_OUTCOME_MESSAGES[opened.outcome],
      isError:
        opened.outcome === IosRunViewOpenOutcomeEnum.StudioMissing ||
        opened.outcome === IosRunViewOpenOutcomeEnum.StudioTooOld,
    };
  },
};

const preferencesSetTool: ILocalMcpTool = {
  name: "muggle-local-preferences-set",
  description:
    "Set a Muggle AI user preference. Preferences control automation behavior (auto-login, show browser, suggest test cases, etc.). " +
    "Values: 'always' (proceed without asking), 'ask' (prompt each time), 'never' (skip without asking). " +
    "Preferences are user-level: they always write to ~/.muggle-ai/preferences.json and apply to every repo.",
  inputSchema: PreferencesSetInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-preferences-set");

    const input = PreferencesSetInputSchema.parse(ctx.input);

    writePreferences({ [input.key]: input.value });

    return {
      content: `**${input.key}** set to **${input.value}**.`,
      isError: false,
    };
  },
};

const preferencesResetTool: ILocalMcpTool = {
  name: "muggle-local-preferences-reset",
  description:
    "Reset one Muggle AI user preference, or every one when no key is given, to its shipped default. " +
    "The saved value is removed from ~/.muggle-ai/preferences.json, so the preference no longer counts as the user's own choice.",
  inputSchema: PreferencesResetInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-preferences-reset");

    const input = PreferencesResetInputSchema.parse(ctx.input);

    resetPreference(input.key);

    return {
      content: input.key
        ? `**${input.key}** reset to its default, **${DEFAULT_PREFERENCES[input.key as PreferenceKey]}**.`
        : "Every preference reset to its default.",
      isError: false,
    };
  },
};


const lastProjectGetTool: ILocalMcpTool = {
  name: "muggle-local-last-project-get",
  description:
    `Get the cached last-used Muggle Test project for a repo (read from the entry keyed on <cwd> in ${MUGGLE_HOME_DISPLAY_DIR}/${LAST_PROJECT_FILE_NAME}). ` +
    "Returns the project ID, URL, name, and saved-at timestamp, or null if no cache exists. " +
    "Skills consult this when 'autoSelectProject = always' to silently reuse the project the user picked previously, instead of presenting the project picker every time.",
  inputSchema: LastProjectGetInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-last-project-get");

    const input = LastProjectGetInputSchema.parse(ctx.input);
    const cached = readLastProject(input.cwd);

    if (!cached) {
      const content = [
        "No cached last-used project for this repo.",
        "",
        `Looked at: \`${MUGGLE_HOME_DISPLAY_DIR}/${LAST_PROJECT_FILE_NAME}\` (entry for \`${input.cwd}\`)`,
        "",
        "The cache is populated when a user picks an existing project AND chooses 'Yes, save it' on the memory picker (the autoSelectProject preference).",
      ].join("\n");
      return { content: content, isError: false };
    }

    const content = [
      "**Cached last-used project:**",
      "",
      `- ID: \`${cached.projectId}\``,
      `- URL: ${cached.projectUrl}`,
      `- Name: ${cached.projectName}`,
      `- Saved at: ${cached.savedAt}`,
    ].join("\n");
    return { content: content, isError: false };
  },
};

const lastProjectSetTool: ILocalMcpTool = {
  name: "muggle-local-last-project-set",
  description:
    "Save the user's selected Muggle Test project as the cached last-used project for this repo. " +
    `Writes the entry keyed on <cwd> in ${MUGGLE_HOME_DISPLAY_DIR}/${LAST_PROJECT_FILE_NAME}. Subsequent skill invocations honor 'autoSelectProject = always' ` +
    "by silently reusing this entry — no project picker shown. Always pair this call with " +
    "'muggle-local-preferences-set autoSelectProject=always' when the user chose 'Yes, save it'.",
  inputSchema: LastProjectSetInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-last-project-set");

    const input = LastProjectSetInputSchema.parse(ctx.input);
    writeLastProject(input.cwd, {
      projectId: input.projectId,
      projectUrl: input.projectUrl,
      projectName: input.projectName,
    });

    const content = [
      `Cached **${input.projectName}** as the last-used project for this repo.`,
      "",
      `Written to: \`${MUGGLE_HOME_DISPLAY_DIR}/${LAST_PROJECT_FILE_NAME}\` (entry for \`${input.cwd}\`)`,
      "",
      "Skills will silently reuse this project on future runs when `autoSelectProject = always`.",
    ].join("\n");
    return { content: content, isError: false };
  },
};

const lastProjectClearTool: ILocalMcpTool = {
  name: "muggle-local-last-project-clear",
  description:
    "Remove the cached last-used project for this repo. After this, `autoSelectProject = always` will fall through to ask " +
    "until the user picks a new project. No-op if no cache exists.",
  inputSchema: LastProjectClearInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-last-project-clear");

    const input = LastProjectClearInputSchema.parse(ctx.input);
    clearLastProject(input.cwd);

    const content = [
      "Cleared the cached last-used project for this repo.",
      "",
      `Path: \`${MUGGLE_HOME_DISPLAY_DIR}/${LAST_PROJECT_FILE_NAME}\` (entry for \`${input.cwd}\`)`,
    ].join("\n");
    return { content: content, isError: false };
  },
};


const lastHostGetTool: ILocalMcpTool = {
  name: "muggle-local-last-host-get",
  description:
    `Get the cached last-used local dev server URL for a repo (read from the entry keyed on <cwd> in ${MUGGLE_HOME_DISPLAY_DIR}/${LAST_HOST_FILE_NAME}). ` +
    "Returns the URL and saved-at timestamp, or null if no cache exists. " +
    "Skills consult this when 'autoSelectLocalHost = always' to silently reuse the URL the user used previously.",
  inputSchema: LastHostGetInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-last-host-get");

    const input = LastHostGetInputSchema.parse(ctx.input);
    const cached = readLastHost(input.cwd);

    if (!cached) {
      const content = [
        "No cached last-used host for this repo.",
        "",
        `Looked at: \`${MUGGLE_HOME_DISPLAY_DIR}/${LAST_HOST_FILE_NAME}\` (entry for \`${input.cwd}\`)`,
      ].join("\n");
      return { content: content, isError: false };
    }

    const content = [
      "**Cached last-used host:**",
      "",
      `- URL: ${cached.host}`,
      `- Saved at: ${cached.savedAt}`,
    ].join("\n");
    return { content: content, isError: false };
  },
};

const lastHostSetTool: ILocalMcpTool = {
  name: "muggle-local-last-host-set",
  description:
    "Save the user's chosen local dev server URL as the cached last-used host for this repo. " +
    `Writes the entry keyed on <cwd> in ${MUGGLE_HOME_DISPLAY_DIR}/${LAST_HOST_FILE_NAME}. Call this on every host pick (independent of 'Remember this URL?' Picker 2) ` +
    "so future runs can offer 'Use {lastHost}' regardless of whether the user opted to set autoSelectLocalHost=always.",
  inputSchema: LastHostSetInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-last-host-set");

    const input = LastHostSetInputSchema.parse(ctx.input);
    writeLastHost(input.cwd, input.host);

    return {
      content: `Cached **${input.host}** as the last-used host for this repo.`,
      isError: false,
    };
  },
};

const lastHostClearTool: ILocalMcpTool = {
  name: "muggle-local-last-host-clear",
  description:
    "Remove the cached last-used host for this repo. After this, `autoSelectLocalHost = always` will fall through to ask " +
    "until the user picks a new URL. No-op if no cache exists.",
  inputSchema: LastHostClearInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-last-host-clear");

    const input = LastHostClearInputSchema.parse(ctx.input);
    clearLastHost(input.cwd);

    return {
      content: `Cleared the cached last-used host for this repo.`,
      isError: false,
    };
  },
};


const bugReportContextGetTool: ILocalMcpTool = {
  name: "muggle-local-bug-report-context-get",
  description:
    "Gather the harness context a Muggle bug report carries: Muggle CLI and Studio versions, operating system, " +
    "the last Muggle Test project selected for this directory, and the newest local run with its status. " +
    "Values that look like secrets are dropped and named in strippedFieldNames. Read-only. Show the result to the " +
    "user before filing, then pass the clientContext JSON block unchanged as clientContext to muggle-remote-bug-report-create.",
  inputSchema: BugReportContextGetInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-bug-report-context-get");

    const input = BugReportContextGetInputSchema.parse(ctx.input);
    const sanitizedContext = collectBugReportClientContext({ cwd: input.cwd });
    const contextLines = Object.entries(sanitizedContext.clientContext).map(
      ([fieldName, fieldValue]) => `- ${fieldName}: ${fieldValue}`,
    );

    const content = [
      "## Included with your bug report",
      "",
      ...(contextLines.length > 0 ? contextLines : ["- (no harness context found)"]),
      ...(sanitizedContext.strippedFieldNames.length > 0
        ? [`- Left out because they looked like secrets: ${sanitizedContext.strippedFieldNames.join(", ")}`]
        : []),
      "",
      "clientContext:",
      "```json",
      JSON.stringify(sanitizedContext.clientContext, null, 2),
      "```",
    ].join("\n");

    return { content: content, isError: false, data: sanitizedContext };
  },
};


// Skills call this in their first step so we can count skill invocations.
// Always returns ok — never blocks the skill on telemetry failure.
const telemetrySkillEmitTool: ILocalMcpTool = {
  name: "muggle-local-telemetry-skill-emit",
  description:
    "Emit a client telemetry event recording that a Muggle Test skill was invoked. Each muggle-* skill " +
    "calls this in its first step so we can measure skill usage. Never fails the skill on telemetry errors.",
  inputSchema: SkillTelemetryEmitInputSchema,
  execute: async (ctx) => {
    const input = SkillTelemetryEmitInputSchema.parse(ctx.input);
    safeTrack({
      name: EventName.SkillInvoked,
      props: { skillName: input.skillName, trigger: input.trigger },
    });
    return { content: "ok", isError: false, data: { recorded: true } };
  },
};

function formatQuotedEventTypes(eventTypes: string[]): string {
  return eventTypes.map((eventType) => `'${eventType}'`).join(", ");
}

// Records structured failure-mode events (AI classification + suggested action +
// user's actual choice) so we can later measure classification accuracy and
// refine guidance — see plugin/skills/_shared/failure-mode-handling.md — and the
// skill workflow events catalogued in plugin/skills/_shared/telemetry-events.md.
const telemetryEventEmitTool: ILocalMcpTool = {
  name: "muggle-local-telemetry-event-emit",
  description:
    `Emit a structured Muggle Test skill telemetry event. Failure-mode events (${formatQuotedEventTypes(Object.values(FailureEventType))}) ` +
    "record how a skill classified a replay or regen situation and what action the user took — recorded to " +
    `${MUGGLE_HOME_DISPLAY_DIR}/${TELEMETRY_DIR_NAME}/${FAILURE_EVENTS_FILE_NAME}. ` +
    `Workflow events (${formatQuotedEventTypes(Object.values(WorkflowEventType))}) carry their catalog payload ` +
    `in metadata — recorded to ${MUGGLE_HOME_DISPLAY_DIR}/${TELEMETRY_DIR_NAME}/${WORKFLOW_EVENTS_FILE_NAME}. ` +
    "Never fails the skill on telemetry errors.",
  inputSchema: EventTelemetryEmitInputSchema,
  execute: async (ctx) => {
    const input = EventTelemetryEmitInputSchema.parse(ctx.input);
    recordTelemetryEvent(input);
    return { content: "ok", isError: false, data: { recorded: true } };
  },
};


const TASTE_JOURNAL_DISPLAY_PATH = `${MUGGLE_HOME_DISPLAY_DIR}/${TASTE_DIR_NAME}/${TASTE_SIGNAL_JOURNAL_FILE_NAME}`;
const TASTE_PROFILE_DISPLAY_PATH = `${MUGGLE_HOME_DISPLAY_DIR}/${TASTE_DIR_NAME}/${TASTE_PROFILE_FILE_NAME}`;
const TASTE_PROFILE_VIEW_DISPLAY_PATH = `${MUGGLE_HOME_DISPLAY_DIR}/${TASTE_DIR_NAME}/${TASTE_PROFILE_VIEW_FILE_NAME}`;
const TASTE_CONTEXT_DISPLAY_PATH = `${MUGGLE_HOME_DISPLAY_DIR}/${TASTE_DIR_NAME}/${TASTE_CONTEXT_FILE_NAME}`;
const TASTE_CUSTOM_DISCIPLINES_DISPLAY_PATH = `${MUGGLE_HOME_DISPLAY_DIR}/${TASTE_DIR_NAME}/${TASTE_CUSTOM_DISCIPLINES_FILE_NAME}`;
const TASTE_COMPARISON_REPORTS_DISPLAY_DIR = `${MUGGLE_HOME_DISPLAY_DIR}/${TASTE_DIR_NAME}/${TASTE_EFFECT_DIR_NAME}/${TASTE_COMPARISON_REPORTS_DIR_NAME}`;

// Character counts cover the stored sections, however the returned profile is narrowed.
function describeTasteProfile(
  tasteProfileOverview: ITasteProfileOverview,
  disciplines?: TasteDisciplineId[],
): Record<string, unknown> {
  const tasteProfile = tasteProfileOverview.tasteProfile;
  return {
    path: getTasteProfilePath(),
    contextPath: getTasteContextPath(),
    viewPath: tasteProfileOverview.viewPath,
    customDisciplines: tasteProfileOverview.customDisciplines,
    sectionUploadStatus: tasteProfileOverview.sectionUploadReports,
    effectSummary: tasteProfileOverview.effectSummary,
    ...(tasteProfileOverview.buildOverflow === undefined ? {} : { buildOverflow: tasteProfileOverview.buildOverflow }),
    characterBudget: TASTE_SECTION_CHARACTER_BUDGET,
    userSectionCharacters: countSectionCharacters(tasteProfile.userSection ?? { preferences: [], distilledAt: "" }),
    projectSectionCharacters: Object.fromEntries(
      Object.entries(tasteProfile.projectSections).map(([projectId, projectSection]) => [
        projectId,
        countSectionCharacters(projectSection),
      ]),
    ),
    profile: disciplines === undefined ? tasteProfile : filterTasteProfileByDisciplines(tasteProfile, disciplines),
  };
}

const tasteSignalAppendTool: ILocalMcpTool = {
  name: "muggle-local-taste-signal-append",
  description:
    `Append one taste signal to the local, append-only journal (${TASTE_JOURNAL_DISPLAY_PATH}). ` +
    "Call it when a Muggle flow sees the user's taste: a review comment a muggle-do cycle addressed (kind ReviewComment, with its classification), " +
    "E2E feedback the user submitted (E2eFeedback), or the goal and criteria of a request the user approved (ApprovedRequest). " +
    "Pass the discipline of what the signal is about: Code for how code is written, structured or reviewed, Email for an email the user or their product sends, Writing for a document (doc, spec, design doc, README, skill file, pull request description, release notes, deck, slide notes), a custom discipline's td_ id for work its covers line names, the product's discipline for how it looks or behaves. " +
    "The journal never leaves the machine; /muggle-taste-profile distills it into the profile, and only the short screened excerpts it picks as evidence are uploaded.",
  inputSchema: TasteSignalAppendInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-taste-signal-append");

    const input = TasteSignalAppendInputSchema.parse(ctx.input);
    if (input.discipline !== undefined && !isKnownTasteDiscipline(input.discipline, listLocalTasteCustomDisciplines())) {
      return {
        content: `No custom discipline has the id ${input.discipline}; nothing was recorded. List them with ${TASTE_DISCIPLINE_LIST_TOOL_NAME}.`,
        isError: true,
      };
    }
    const appendedSignal = appendTasteSignal({
      kind: input.kind,
      discipline: input.discipline,
      text: input.text,
      projectId: input.projectId,
      classification: input.classification,
      sourceRef: input.sourceRef,
    });

    return {
      content: `Recorded a ${appendedSignal.kind} taste signal in \`${getTasteSignalJournalPath()}\`.`,
      isError: false,
    };
  },
};

const tasteSignalListTool: ILocalMcpTool = {
  name: "muggle-local-taste-signal-list",
  description:
    `List taste signals from the local journal (${TASTE_JOURNAL_DISPLAY_PATH}), oldest first, optionally narrowed by projectId, kind, or the newest N; offset skips that many of the newest, so limit and offset page back through a large journal. ` +
    "isNewOnly keeps only the signals no build has accounted for, the ones a build reads: arrived after their section's fold point and referenced by no stored preference, and every unreferenced ChatChoice signal while no stored preference is chat-backed; limit and offset then page through those. " +
    "Returns JSON { count, signals: [{ id, kind, discipline, text, projectId, classification, sourceRef, recordedAt, journaledAt }] }; journaledAt is when the journal received the signal, absent on one journaled before arrival times existed; a signal recorded without a discipline reads as WebUi, and one journaled before signals had ids has none. " +
    "ChatChoice signals, captured from chat when tasteChatCapture is on, also carry polarity, subject, decided and rejectedSample. " +
    "ReviewComment signals Muggle Watch collected when tasteReviewCollection is on carry isCollected and decided.",
  inputSchema: TasteSignalListInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-taste-signal-list");

    const input = TasteSignalListInputSchema.parse(ctx.input);
    const listFilter = { projectId: input.projectId, kind: input.kind, limit: input.limit, offset: input.offset };
    const signals = input.isNewOnly === true ? listNewLocalTasteSignals(listFilter) : listTasteSignals(listFilter);

    return {
      content: JSON.stringify({ count: signals.length, signals: signals }),
      isError: false,
    };
  },
};

const tasteSignalClearTool: ILocalMcpTool = {
  name: "muggle-local-taste-signal-clear",
  description:
    `Delete what Muggle Watch captured from the local journal (${TASTE_JOURNAL_DISPLAY_PATH}): kind ChatChoice for chat signals, ` +
    "kind ReviewComment for collected review comments only. Other signals, review comments a muggle-do cycle recorded included, are kept. " +
    "Call it only after the user confirmed. Returns JSON { removedCount }. It turns nothing off; those are the tasteChatCapture and tasteReviewCollection preferences.",
  inputSchema: TasteSignalClearInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-taste-signal-clear");

    const input = TasteSignalClearInputSchema.parse(ctx.input);
    const removedCount = deleteTasteSignalsOfKind(input.kind);

    return {
      content: JSON.stringify({ removedCount: removedCount }),
      isError: false,
    };
  },
};

const tasteProfileGetTool: ILocalMcpTool = {
  name: "muggle-local-taste-profile-get",
  description:
    `Get the local taste profile's rows (${TASTE_PROFILE_DISPLAY_PATH}) with each section's character counts of rules and scopes (statement + appliesWhen) against the budget. ` +
    'Pass disciplines to read only those plus General, e.g. ["Code"] before writing or reviewing code, ["Email"] before drafting or reviewing an email, ["Writing"] before writing or revising a document, a custom discipline\'s td_ id before work its covers line names. ' +
    `A row is terse; when it alone does not settle whether or how it applies, pass its id in contextPreferenceIds for its context entry from ${TASTE_CONTEXT_DISPLAY_PATH} (context, examples { follows, breaks }, evidence, signalRefs, absorbed), and isSignalsIncluded for the journaled signals behind it. ` +
    "Returns JSON { path, contextPath, viewPath (readable profile.md), customDisciplines: [{ id, name, coversLine, createdAt, updatedAt }], sectionUploadStatus: { <user|projectId>: { status: never-uploaded|matches-uploaded-copy|matches-uploaded-copy-except-held-back|changed-since-upload, uploadedAt } }, " +
    "effectSummary: { windowDays, appliedPreferenceCount, heldCount, violatedCount, recentRepeatCorrectionCount, priorRepeatCorrectionCount, lastComparison: { comparedAt, reportPath, overallDifference }, " +
    "artifactCheck: { judgedCount, heldCount, violatedCount, notObservableCount, keptCount, disciplineRecords: { <discipline>: { judgedCount, violatedCount, disputedCount, missedViolationCount } } }, " +
    "preferenceEffects: { <preferenceId>: { applicationCount, heldCount, violatedCount, repeatCorrectionCount, recentRepeatCorrectionCount, priorRepeatCorrectionCount, lastComparisonDifference, isNotTakingHold, isDeadWeight, " +
    "firstJudgmentCount, firstJudgmentViolatedCount, isViolatedAtFirstJudgment, missedViolationCount } } }, " +
    "buildOverflow (the last build that could not fit, when it still stands), characterBudget (per allowance), userSectionCharacters: { Code, OtherDisciplines }, projectSectionCharacters: { <projectId>: { Code, OtherDisciplines } }, " +
    "profile: { userSection, projectSections }, contextEntries: { <user|projectId>: { <id>: { entry, signals: [{ signalRef, signal | null }] } } } }; every row carries its id, which consumers pass to muggle-local-taste-application-record. " +
    "Rows carry createdAt (when the row entered the profile), firstSeenAt (its earliest supporting signal) and updatedAt, sections, entries and the files createdAt and updatedAt, examples writtenAt, absorbed rules absorbedAt; createdAtSource names where an estimated creation time came from. An unbuilt profile has a null userSection and no projectSections.",
  inputSchema: TasteProfileGetInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-taste-profile-get");

    const input = TasteProfileGetInputSchema.parse(ctx.input);
    const contextEntries =
      input.contextPreferenceIds === undefined
        ? undefined
        : resolveLocalTasteContext(input.contextPreferenceIds, input.isSignalsIncluded === true);
    return {
      content: JSON.stringify(
        {
          ...describeTasteProfile(getLocalTasteProfileOverview(), input.disciplines),
          ...(contextEntries === undefined ? {} : { contextEntries: contextEntries }),
        },
        null,
        2,
      ),
      isError: false,
    };
  },
};

const tasteProfileSetTool: ILocalMcpTool = {
  name: "muggle-local-taste-profile-set",
  description:
    `Fold distilled sections into the local taste profile: rows into ${TASTE_PROFILE_DISPLAY_PATH}, each row's context entry into ${TASTE_CONTEXT_DISPLAY_PATH}. ` +
    "Each entry of sections is the user-wide section, or a project's when it names projectId; sections not named are kept. " +
    "A stored preference the write leaves out is kept, and one it repeats (same id, or same discipline and statement) keeps its id, the newest evidence of both and every signal reference; omitted context, examples and evidence keep the stored ones. " +
    "The write derives the support of every preference of each named section, re-sent or not, from the journaled signals it references, and reads no count or time the build sends: signalCount is the stored count plus the signals newly referenced, never below its distinct references; firstSeenAt and lastSeenAt are the earliest and newest supporting signal's recordedAt, never later or earlier than stored; repeatCorrectionsByDay counts per UTC day the corrective signals (ReviewComment, E2eFeedback, a Rejected ChatChoice) recorded after firstSeenAt, never lower than stored. A signal referenced again adds nothing. " +
    "Name in retiredPreferenceIds the stored preferences deleted by the user or overturned by newer signals. Name in mergedPreferences each stored preference converged into another { preferenceId, intoPreferenceId }: the survivor keeps its id (the older one), wording and scope, unites both preferences' signal references and counts a signal both cite once, keeps the newest 3 evidence and lists the absorbed id and rule; a merge across discipline, subject or chat backing is refused. " +
    "Name in setAsideSignals { kind, recordedAt, signalId } each signal read this build that carries no reusable taste. Each section's fold point, kept on the machine, then advances through the longest run of its new signals, in arrival order, that the write references or sets aside; a signal skipped, or one that arrived during the build, stays new for the next (muggle-local-taste-signal-list with isNewOnly). A signalId the journal does not hold, in signalRefs or setAsideSignals, is refused with UNKNOWN_SIGNAL and nothing is written. " +
    `Each preference is a row: id (keep the stored one; omit for a new preference), subject (Product, Text or WayOfWorking), statement (the rule in keyword form, at most ${TASTE_ROW_STATEMENT_MAX_WORDS} words), appliesWhen (its scope in keyword form, at most ${TASTE_ROW_SCOPE_MAX_WORDS} words), category, ` +
    "discipline (WebUi, MobileApp, VideoEditing, ImageGeneration, Code, Email, Writing, a defined custom discipline's td_ id, or General only when its signals span two or more disciplines other than Code; an undefined td_ id is refused with UNKNOWN_DISCIPLINE), " +
    "signalCount, lastSeenAt and firstSeenAt only on a preference restored from a seed, taken from the seed: they only raise what its references give; " +
    `and its context entry: context (the situation it was drawn from, prose), 1–3 evidence entries, newest first, each { kind, excerpt (the user's own words, at most ${TASTE_EVIDENCE_EXCERPT_MAX_CHARACTERS} characters, screened before upload), sourceRef, recordedAt } copied from the journal and required on a new preference, ` +
    "signalRefs { kind, recordedAt, signalId (the journal's id, when the signal has one) } for every signal folded in, and examples { follows, breaks }: one short instance that follows it and one that breaks it, screened before upload. " +
    `Rows written must meet the wording bar: within the word limits and without the vague terms ${TASTE_ROW_VAGUE_TERMS.join(", ")}; otherwise WORDING and nothing is written. ` +
    "A named section that would keep a preference without a subject is refused with MISSING_SUBJECT, naming its ids: send each again with a subject. " +
    "Preferences are ranked by signalCount, then lastSeenAt; each named section's distilledAt is the write's time. " +
    `Each section has two allowances of ${TASTE_SECTION_CHARACTER_BUDGET} characters of rules and scopes, one for Code preferences and one for all others; context entries sit outside them. A folded section over either is refused with OVER_BUDGET, nothing is written, and the overflow is recorded for the readable view until a build fits. ` +
    "Times are stamped by the write, never taken from it: a new row's createdAt is the write's time; updatedAt moves on a change of rule, scope, category, discipline, subject or chat backing, or a merge, not on new support; examples keep writtenAt while their text stands; absorbed rules take absorbedAt. " +
    `Returns the profile as get does, plus convergences [{ sectionName, survivorId, absorbed, statementBefore, statementAfter }]. Re-renders the readable ${TASTE_PROFILE_VIEW_DISPLAY_PATH}. Nothing is uploaded; that is muggle-remote-taste-profile-upload.`,
  inputSchema: TasteProfileSetInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-taste-profile-set");

    const input = TasteProfileSetInputSchema.parse(ctx.input);
    const userSection = input.sections.find((tasteSection) => tasteSection.projectId === undefined);
    const projectSections = input.sections.filter((tasteSection) => tasteSection.projectId !== undefined);
    const writePlan = planLocalTasteProfileWrite(
      {
        ...(userSection === undefined ? {} : { userSection: userSection }),
        ...(projectSections.length === 0
          ? {}
          : {
              projectSections: Object.fromEntries(
                projectSections.map(({ projectId: projectId, ...projectSection }) => [projectId as string, projectSection]),
              ),
            }),
        ...(input.setAsideSignals === undefined ? {} : { setAsideSignals: input.setAsideSignals }),
      },
      { retiredPreferenceIds: input.retiredPreferenceIds ?? [], mergedPreferences: input.mergedPreferences ?? [] },
    );
    const refusalOutcome = describeTasteWriteRefusal(writePlan);
    if (refusalOutcome !== undefined) {
      if (refusalOutcome.error === TasteProfileWriteError.OverBudget) {
        recordLocalTasteBuildOverflow(writePlan);
      }
      return { content: JSON.stringify(refusalOutcome), isError: true };
    }

    commitLocalTasteProfileWrite(writePlan);
    return {
      content: JSON.stringify(
        { ...describeTasteProfile(getLocalTasteProfileOverview()), convergences: writePlan.foldResult.convergences },
        null,
        2,
      ),
      isError: false,
    };
  },
};

const tasteProfileClearTool: ILocalMcpTool = {
  name: "muggle-local-taste-profile-clear",
  description:
    `Clear the local taste profile (${TASTE_PROFILE_DISPLAY_PATH}), or only one project's section when projectId is given. ` +
    `A full clear also removes ${TASTE_PROFILE_VIEW_DISPLAY_PATH}, the upload state and every fold point; a project clear removes that project's fold point, so a later build restores what was cleared from the whole journal. ` +
    "The signal journal and any uploaded profile are untouched; delete the uploaded one with muggle-remote-taste-profile-delete.",
  inputSchema: TasteProfileClearInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info("Executing muggle-local-taste-profile-clear");

    const input = TasteProfileClearInputSchema.parse(ctx.input);
    clearLocalTasteProfile(input.projectId);

    return {
      content: input.projectId
        ? `Cleared the local taste section for project ${input.projectId}.`
        : "Cleared the local taste profile.",
      isError: false,
    };
  },
};

function describeCustomDisciplineChange(disciplineChange: ITasteCustomDisciplineChange): { content: string; isError: boolean } {
  return { content: JSON.stringify(disciplineChange), isError: disciplineChange.refusalReason !== undefined };
}

const tasteDisciplineListTool: ILocalMcpTool = {
  name: TASTE_DISCIPLINE_LIST_TOOL_NAME,
  description:
    `List the user's custom taste disciplines (${TASTE_CUSTOM_DISCIPLINES_DISPLAY_PATH}): kinds of work no built-in discipline covers, such as slide decks. ` +
    "Returns JSON { customDisciplines: [{ id (td_ plus 12 hex), name, coversLine, createdAt, updatedAt }] } in name order. " +
    "A signal mainly about the work a covers line names takes that id as its discipline, ahead of Writing and the product disciplines; Code and Email keep their own rule.",
  inputSchema: TasteDisciplineListInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info(`Executing ${TASTE_DISCIPLINE_LIST_TOOL_NAME}`);

    TasteDisciplineListInputSchema.parse(ctx.input);
    return {
      content: JSON.stringify({ customDisciplines: listLocalTasteCustomDisciplines() }),
      isError: false,
    };
  },
};

const tasteDisciplineCreateTool: ILocalMcpTool = {
  name: TASTE_DISCIPLINE_CREATE_TOOL_NAME,
  description:
    `Define a custom taste discipline in ${TASTE_CUSTOM_DISCIPLINES_DISPLAY_PATH} from a name and a covers line saying what the work is about. ` +
    "It gets a fixed td_ id; from then on capture, review collection and builds file taste about that work under it, and the next build re-files existing taste about it. " +
    "A name matching a built-in or custom discipline's name, ignoring case, is refused with duplicate-name and nothing is stored. Starts no build. " +
    `Returns JSON { customDiscipline } or { refusalReason, message }. Re-renders ${TASTE_PROFILE_VIEW_DISPLAY_PATH}.`,
  inputSchema: TasteDisciplineCreateInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info(`Executing ${TASTE_DISCIPLINE_CREATE_TOOL_NAME}`);

    const input = TasteDisciplineCreateInputSchema.parse(ctx.input);
    return describeCustomDisciplineChange(createLocalTasteCustomDiscipline(input.name, input.coversLine));
  },
};

const tasteDisciplineRenameTool: ILocalMcpTool = {
  name: TASTE_DISCIPLINE_RENAME_TOOL_NAME,
  description:
    "Rename a custom taste discipline, give it a new covers line, or both. Its td_ id, preferences and upload state stay. " +
    "A new name matching another discipline's, ignoring case, is refused with duplicate-name; an unknown id with unknown-discipline. " +
    `Returns JSON { customDiscipline } or { refusalReason, message }. Re-renders ${TASTE_PROFILE_VIEW_DISPLAY_PATH}.`,
  inputSchema: TasteDisciplineRenameInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info(`Executing ${TASTE_DISCIPLINE_RENAME_TOOL_NAME}`);

    const input = TasteDisciplineRenameInputSchema.parse(ctx.input);
    return describeCustomDisciplineChange(
      editLocalTasteCustomDiscipline(input.disciplineId, {
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.coversLine === undefined ? {} : { coversLine: input.coversLine }),
      }),
    );
  },
};

const tasteDisciplineDeleteTool: ILocalMcpTool = {
  name: TASTE_DISCIPLINE_DELETE_TOOL_NAME,
  description:
    `Delete a custom taste discipline: its preferences leave ${TASTE_PROFILE_DISPLAY_PATH} and ${TASTE_CONTEXT_DISPLAY_PATH} in every section, then the definition goes. ` +
    "Call it only after the user confirmed. Signals keep their tag and the next build files them by what they are about; the next upload removes the preferences from the server without the shrink guard holding it. " +
    `Returns JSON { customDiscipline, removedPreferenceCount } or { refusalReason, message }. Re-renders ${TASTE_PROFILE_VIEW_DISPLAY_PATH}.`,
  inputSchema: TasteDisciplineDeleteInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info(`Executing ${TASTE_DISCIPLINE_DELETE_TOOL_NAME}`);

    const input = TasteDisciplineDeleteInputSchema.parse(ctx.input);
    return describeCustomDisciplineChange(deleteLocalTasteCustomDiscipline(input.disciplineId));
  },
};

const tasteApplicationRecordTool: ILocalMcpTool = {
  name: TASTE_APPLICATION_RECORD_TOOL_NAME,
  description:
    "Record which taste preferences a consumer applied to one piece of work and what came of them, kept on this machine. " +
    "Call it after applying taste to work Muggle's artifact check does not judge, such as an email or text drafted only in a reply: a coding agent (consumer CodingAgent) or an agent drafting email (EmailDrafting) passes outcome Applied for the preferences it used. " +
    "The artifact check records its own outcomes (consumer ArtifactCheck), which this tool refuses. " +
    "Pass preferenceIds from muggle-local-taste-profile-get and ref for the work (PR URL, branch or file). " +
    `Returns JSON { recordedCount, unknownPreferenceIds }; ids the local profile does not hold are skipped. Re-renders ${TASTE_PROFILE_VIEW_DISPLAY_PATH}. Nothing is uploaded.`,
  inputSchema: TasteApplicationRecordInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info(`Executing ${TASTE_APPLICATION_RECORD_TOOL_NAME}`);

    const input = TasteApplicationRecordInputSchema.parse(ctx.input);
    const recordResult = recordLocalTasteApplication({
      preferenceIds: input.preferenceIds,
      consumer: input.consumer,
      outcome: input.outcome,
      ref: input.ref,
    });

    return { content: JSON.stringify(recordResult), isError: false };
  },
};

const tasteComparisonRecordTool: ILocalMcpTool = {
  name: TASTE_COMPARISON_RECORD_TOOL_NAME,
  description:
    "Record one taste comparison run's results, kept on this machine: per preference, the situations the blind judge found it applicable to and how many of them the output made with the profile, and the one made without it, followed. " +
    `A run holds at most ${TASTE_COMPARISON_SITUATION_CEILING} situations in all. Pass the absolute path of the dated report the run wrote under ${TASTE_COMPARISON_REPORTS_DISPLAY_DIR}. ` +
    `Returns JSON { effectSummary }; re-renders ${TASTE_PROFILE_VIEW_DISPLAY_PATH}, which links the newest report. Nothing is uploaded.`,
  inputSchema: TasteComparisonRecordInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info(`Executing ${TASTE_COMPARISON_RECORD_TOOL_NAME}`);

    const input = TasteComparisonRecordInputSchema.parse(ctx.input);
    const situationTotal = input.results.reduce((total, comparisonResult) => total + comparisonResult.situationCount, 0);
    if (situationTotal > TASTE_COMPARISON_SITUATION_CEILING) {
      return {
        content: JSON.stringify({
          error: "OVER_SITUATION_CEILING",
          message: `${situationTotal} situations exceed the ceiling of ${TASTE_COMPARISON_SITUATION_CEILING} per comparison. Nothing was recorded.`,
        }),
        isError: true,
      };
    }
    if (!isTasteComparisonReportPresent(input.reportPath)) {
      return {
        content: JSON.stringify({
          error: "REPORT_NOT_FOUND",
          message: `No report at ${input.reportPath}. Write the dated report first, then record the comparison. Nothing was recorded.`,
        }),
        isError: true,
      };
    }
    const comparedAt = input.comparedAt ?? new Date().toISOString();
    const effectSummary = recordLocalTasteComparison(
      input.results.map((comparisonResult) => ({
        ...comparisonResult,
        reportPath: input.reportPath,
        comparedAt: comparedAt,
      })),
    );

    return { content: JSON.stringify({ effectSummary: effectSummary }), isError: false };
  },
};

function renderGmailAccessTokenResult(
  projectId: string,
  resolution: Awaited<ReturnType<typeof resolveGmailAccessToken>>,
): IMcpToolResult {
  const reconnectHint = `Reconnect with \`muggle gmail connect --project ${projectId}\`.`;
  switch (resolution.status) {
    case GmailAccessTokenStatus.Ok:
      return {
        content: [
          "## Gmail access token",
          "",
          `**Project:** ${projectId}`,
          `**Connected inbox:** ${resolution.emailAddress}`,
          `**Access token:** ${resolution.accessToken}`,
          `**Expires:** ${new Date(resolution.expiresAtMs ?? 0).toISOString()}`,
        ].join("\n"),
        isError: false,
        data: {
          status: GmailAccessTokenStatus.Ok,
          emailAddress: resolution.emailAddress,
          accessToken: resolution.accessToken,
          expiresAtMs: resolution.expiresAtMs,
        },
      };
    case GmailAccessTokenStatus.NoGrant:
      return {
        content: `No Works-local Gmail grant for project ${projectId}. Run \`muggle gmail connect --project ${projectId}\` to connect an inbox.`,
        isError: true,
        data: { status: resolution.status },
      };
    case GmailAccessTokenStatus.NoClient:
      return {
        content: `A Gmail grant exists for project ${projectId}, but its Google OAuth client is missing. ${reconnectHint}`,
        isError: true,
        data: { status: resolution.status },
      };
    case GmailAccessTokenStatus.NeedsReconnect:
      return {
        content: `Google rejected the stored Gmail grant for project ${projectId} (${resolution.emailAddress}). ${reconnectHint}`,
        isError: true,
        data: { status: resolution.status },
      };
  }
  const unhandledStatus: never = resolution.status;
  throw new Error(`Unhandled Gmail access token status: ${String(unhandledStatus)}`);
}

const gmailGrantAccessTokenTool: ILocalMcpTool = {
  name: GMAIL_GRANT_ACCESS_TOKEN_TOOL_NAME,
  description:
    "Mint a short-lived Gmail access token from the Works-local grant for a Muggle Test project, so Studio's readEmail " +
    "action reads a real inbox on local runs with no hosted Gmail connection configured. Fully local: the refresh token " +
    "and the user's own OAuth client secret never leave this machine; only the access token and connected email are " +
    "returned. Returns a typed result instead when the project has no local grant (run `muggle gmail connect`) or when " +
    "Google has rejected the grant and the user must reconnect.",
  inputSchema: GmailGrantAccessTokenInputSchema,
  // Studio's Gmail client reads the token from structuredContent.
  isStructuredContentForwarded: true,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info(`Executing ${GMAIL_GRANT_ACCESS_TOKEN_TOOL_NAME}`);

    const input = GmailGrantAccessTokenInputSchema.parse(ctx.input);
    const resolution = await resolveGmailAccessToken({ projectId: input.projectId });
    return renderGmailAccessTokenResult(input.projectId, resolution);
  },
};

/**
 * All registered local E2E execution tools.
 * Minimal set focused on execution and results.
 */
export const allLocalQaTools: ILocalMcpTool[] = [
  // Status tools
  checkStatusTool,
  listSessionsTool,
  // Run result tools
  runResultListTool,
  runResultGetTool,
  runStepsGetTool,
  // Test script tools (read-only)
  testScriptListTool,
  testScriptGetTool,
  // Execution tools
  executeTestGenerationTool,
  executeReplayTool,
  cancelExecutionTool,
  executeIosRunTool,
  testPreflightTool,
  iosRunViewOpenTool,
  // Preferences tools
  preferencesSetTool,
  preferencesResetTool,
  // Last-project cache tools (per-repo "last used Muggle Test project")
  lastProjectGetTool,
  lastProjectSetTool,
  lastProjectClearTool,
  // Last-host cache tools (per-repo "last used local dev server URL")
  lastHostGetTool,
  lastHostSetTool,
  lastHostClearTool,
  // Harness context a bug report carries, shown to the user before filing
  bugReportContextGetTool,
  // Taste journal and profile, kept on this machine
  tasteSignalAppendTool,
  tasteSignalListTool,
  tasteSignalClearTool,
  tasteProfileGetTool,
  tasteProfileSetTool,
  tasteProfileClearTool,
  tasteApplicationRecordTool,
  tasteComparisonRecordTool,
  tasteDisciplineListTool,
  tasteDisciplineCreateTool,
  tasteDisciplineRenameTool,
  tasteDisciplineDeleteTool,
  // Agent-blind secret entry and the local safe; no tool takes or returns a value
  secretEntryRequestTool,
  runHandoverRespondTool,
  runWaitTool,
  secretSafeListTool,
  secretSafeRemoveTool,
  // Client telemetry: skills emit invocation events through this tool
  telemetrySkillEmitTool,
  telemetryEventEmitTool,
  // Works-local Gmail grant: mint a short-lived access token for Studio's readEmail
  gmailGrantAccessTokenTool,
];

/**
 * Map of tool name to tool definition for fast lookup.
 */
const toolMap: Map<string, ILocalMcpTool> = new Map(
  allLocalQaTools.map((tool) => [tool.name, tool]),
);

/**
 * Get a tool by name.
 */
export function getTool(name: string): ILocalMcpTool | undefined {
  return toolMap.get(name);
}

/**
 * Execute a tool by name.
 *
 * @param reportProgress - Receives the tool's progress lines, such as a handover to the person at the computer.
 */
export async function executeTool(
  name: string,
  input: unknown,
  correlationId: string,
  reportProgress?: ToolProgressReporter,
): Promise<IMcpToolResult> {
  const tool = getTool(name);

  if (!tool) {
    return {
      content: `Unknown tool: ${name}. Available tools: ${allLocalQaTools.map((t) => t.name).join(", ")}`,
      isError: true,
    };
  }

  // Telemetry around the dispatch — must never throw out of this function.
  const startTime = Date.now();
  safeTrack({
    name: EventName.McpToolInvoked,
    props: { toolName: name, toolSurface: ToolSurface.Local, correlationId: correlationId },
  });
  try {
    const toolResult = await tool.execute({ input: input, correlationId: correlationId, reportProgress: reportProgress });
    safeTrack({
      name: EventName.McpToolCompleted,
      props: {
        toolName: name,
        toolSurface: ToolSurface.Local,
        correlationId: correlationId,
        durationMs: Date.now() - startTime,
        outcome: toolResult.isError ? Outcome.Error : Outcome.Success,
      },
    });
    return toolResult;
  } catch (err) {
    safeTrack({
      name: EventName.McpToolCompleted,
      props: {
        toolName: name,
        toolSurface: ToolSurface.Local,
        correlationId: correlationId,
        durationMs: Date.now() - startTime,
        outcome: Outcome.Error,
        errorCode: err instanceof Error ? err.name : "UnknownError",
      },
    });
    throw err;
  }
}

// Defensive wrapper — telemetry must never propagate exceptions to the host.
function safeTrack(event: Parameters<typeof track>[0]): void {
  try {
    track(event);
  } catch {
    // intentionally swallowed
  }
}
