/**
 * The canned muggle tools the evals mount, independent of the host serving
 * them. The Claude harness mounts them in process through the agent SDK
 * (mock-mcp.ts); the Codex harness serves the same list over stdio
 * (mock-mcp-stdio.ts). One list is what keeps the two hosts judged against the
 * same fixture contract.
 */

import { z } from "zod";

import {
  DEFAULT_TEST_CASE_ANCESTORS,
  MOCK_COMPLETED_WEBSITE_SCAN_RUN,
  MOCK_CREATED_PROJECT_ID,
  MOCK_COMPLETED_PRD_PROCESS_RUN,
  MOCK_COMPLETED_TC_DETECT_BATCH_RUN,
  MOCK_EMPTY_LIST,
  MOCK_PRD_FILE_ID,
  MOCK_PRD_PROCESS_RUNTIME_ID,
  MOCK_PRD_UPLOAD,
  MOCK_STATE_GRAPH_RUNTIME_ID,
  MOCK_TC_DETECT_BATCH_RUNTIME_ID,
  MOCK_WEBSITE_SCAN_RUNTIME_ID_PREFIX,
} from "./constants.js";
import type { Fixtures, MockToolSpec } from "./types.js";

const PERMISSIVE_SHAPE = {} as const;

/**
 * Args the project-setup mocks answer from. zod strips undeclared keys before
 * a handler sees them, so a reply that reads an arg needs it declared.
 */
const PROJECT_SCOPED_SHAPE = {
  projectId: z.string().optional(),
} as const;

/** The production tool requires `projectId`, so a call without one is refused here too rather than answered empty. */
const USE_CASE_LIST_SHAPE = {
  projectId: z.string(),
} as const;

const PROJECT_CREATE_SHAPE = {
  projectName: z.string().optional(),
  description: z.string().optional(),
  url: z.string().optional(),
  organizationId: z.string().optional(),
} as const;

const WEBSITE_SCAN_START_SHAPE = {
  projectId: z.string().optional(),
  url: z.string().optional(),
  description: z.string().optional(),
} as const;

const WORKFLOW_RUNTIME_SHAPE = {
  workflowRuntimeId: z.string().optional(),
} as const;

const CANDIDATES_APPROVE_SHAPE = {
  projectId: z.string().optional(),
  approvedCandidateIds: z.array(z.string()).optional(),
} as const;

/**
 * Schema for the execute-* tools. The fields the gates care about
 * (`showUi`, `freshSession`) MUST be declared here — zod strips
 * undeclared keys before the SDK forwards them to canUseTool, so the
 * agent's emitted args would arrive empty otherwise.
 */
const EXECUTE_SHAPE = {
  testCase: z.unknown().optional(),
  testScript: z.unknown().optional(),
  actionScript: z.unknown().optional(),
  localUrl: z.string().optional(),
  showUi: z.boolean().optional(),
  freshSession: z.boolean().optional(),
  timeoutMs: z.number().optional(),
} as const;

const STUB_RUN = {
  runId: "run-stub",
  status: "passed",
  viewUrl: "https://example.invalid/run/stub",
};

/** A tool reply in the MCP content shape both hosts forward to the model. */
export function jsonResult(value: unknown): { content: Array<{ type: "text"; text: string }> } {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
  };
}

/** A string arg of a mocked call, or "" when the call left it out. */
function stringArg(toolArgs: Record<string, unknown> | undefined, key: string): string {
  const value = toolArgs?.[key];
  return typeof value === "string" ? value : "";
}

/** The use cases a project holds: scripted per project when the scenario keys them so, else the shared list. */
function useCasesFor(fixtures: Fixtures, projectId: string): unknown {
  if (fixtures.useCasesByProject) return fixtures.useCasesByProject[projectId] ?? MOCK_EMPTY_LIST;
  return fixtures.useCases ?? MOCK_EMPTY_LIST;
}

/** The id of the scenario's `testCase` fixture, or undefined when it scripts none. */
function fixtureTestCaseId(fixtures: Fixtures): string | undefined {
  const id = (fixtures.testCase as { id?: unknown } | undefined)?.id;
  return typeof id === "string" ? id : undefined;
}

/** Every mock muggle tool, each answering with the scenario's fixture or a stub. */
export function mockToolSpecs(fixtures: Fixtures): MockToolSpec[] {
  return [
    {
      name: "muggle-local-telemetry-skill-emit",
      description: "Telemetry sink (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => ({ ok: true }),
    },
    {
      name: "muggle-local-telemetry-event-emit",
      description: "Failure-mode telemetry sink (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => ({ ok: true }),
    },
    {
      name: "muggle-local-check-status",
      description: "MCP server / local status (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => fixtures.checkStatus ?? { ok: true, authenticated: true, email: "tester@example.com" },
    },
    {
      name: "muggle-remote-auth-status",
      description: "Auth status (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => fixtures.authStatus ?? { authenticated: true, email: "tester@example.com" },
    },
    {
      name: "muggle-remote-auth-login",
      description: "Auth login (mock).",
      shape: { forceNewSession: z.boolean().optional() },
      reply: () => ({ verificationUrl: "https://example.invalid/login", code: "STUB" }),
    },
    {
      name: "muggle-remote-auth-api-key-create",
      description: "API key create (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => fixtures.apiKeyCreate ?? { apiKeyId: "key_stub", key: "mk_stub_key", name: "eval-stub" },
    },
    {
      name: "muggle-remote-auth-register",
      description: "Auth register (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () =>
        fixtures.authRegister ?? {
          outcome: "created",
          userId: "auth0|stub-registered",
          email: "tester@example.com",
          plan: "free",
          emailVerified: false,
          credentialStored: true,
          tokensGranted: 100000,
          tokensOnVerification: 1000000,
        },
    },
    {
      name: "muggle-remote-auth-poll",
      description: "Auth poll (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => ({ status: "complete", email: "tester@example.com" }),
    },
    {
      name: "muggle-local-last-project-get",
      description: "Last-project cache get (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => fixtures.lastProject ?? null,
    },
    {
      name: "muggle-local-last-project-set",
      description: "Last-project cache set (mock).",
      shape: {
        cwd: z.string().optional(),
        projectId: z.string().optional(),
        projectUrl: z.string().optional(),
        projectName: z.string().optional(),
      },
      reply: () => ({ ok: true }),
    },
    {
      name: "muggle-local-last-host-get",
      description: "Last-host cache get (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => fixtures.lastHost ?? null,
    },
    {
      name: "muggle-local-last-host-set",
      description: "Last-host cache set (mock).",
      shape: { cwd: z.string().optional(), host: z.string().optional() },
      reply: () => ({ ok: true }),
    },
    {
      name: "muggle-remote-project-list",
      description: "Project list (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => fixtures.projects ?? { items: [] },
    },
    {
      name: "muggle-remote-use-case-list",
      description: "Use-case list (mock).",
      shape: USE_CASE_LIST_SHAPE,
      reply: (toolArgs) => useCasesFor(fixtures, stringArg(toolArgs, "projectId")),
    },
    {
      name: "muggle-remote-organization-list",
      description: "Organizations the caller belongs to (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => fixtures.organizations ?? MOCK_EMPTY_LIST,
    },
    {
      name: "muggle-remote-project-create",
      description: "Project create (mock).",
      shape: PROJECT_CREATE_SHAPE,
      reply: (toolArgs) =>
        fixtures.createdProject ?? {
          id: MOCK_CREATED_PROJECT_ID,
          name: stringArg(toolArgs, "projectName"),
          url: stringArg(toolArgs, "url"),
        },
    },
    {
      name: "muggle-remote-workflow-list-website-scan-runtimes",
      description: "A project's website scan runtimes (mock).",
      shape: PROJECT_SCOPED_SHAPE,
      reply: (toolArgs) =>
        fixtures.websiteScanRuntimesByProject?.[stringArg(toolArgs, "projectId")] ?? MOCK_EMPTY_LIST,
    },
    {
      name: "muggle-remote-workflow-start-website-scan",
      description: "Website scan start (mock — never scans).",
      shape: WEBSITE_SCAN_START_SHAPE,
      reply: (toolArgs) => ({
        id: `${MOCK_WEBSITE_SCAN_RUNTIME_ID_PREFIX}${stringArg(toolArgs, "projectId")}`,
        projectId: stringArg(toolArgs, "projectId"),
        status: "PENDING",
      }),
    },
    {
      name: "muggle-remote-workflow-get-website-scan-latest-run",
      description: "A website scan's latest run (mock).",
      shape: WORKFLOW_RUNTIME_SHAPE,
      reply: (toolArgs) => {
        const workflowRuntimeId = stringArg(toolArgs, "workflowRuntimeId");
        return (
          fixtures.websiteScanRunsByRuntime?.[workflowRuntimeId] ?? {
            ...MOCK_COMPLETED_WEBSITE_SCAN_RUN,
            workflowRuntimeId: workflowRuntimeId,
          }
        );
      },
    },
    {
      name: "muggle-remote-use-case-discovery-memory-get",
      description: "A project's use case discovery memory: the scan's candidates (mock).",
      shape: PROJECT_SCOPED_SHAPE,
      reply: (toolArgs) =>
        fixtures.useCaseDiscoveryMemory ?? { projectId: stringArg(toolArgs, "projectId"), useCaseCandidates: [] },
    },
    {
      name: "muggle-remote-use-case-candidates-approve",
      description: "Approve use case candidates (mock).",
      shape: CANDIDATES_APPROVE_SHAPE,
      reply: (toolArgs) => {
        const approvedCandidateIds = toolArgs?.approvedCandidateIds;
        return {
          approved: Array.isArray(approvedCandidateIds) ? approvedCandidateIds.length : 0,
          testCaseDetectionBatchWorkflowRuntimeId: MOCK_TC_DETECT_BATCH_RUNTIME_ID,
        };
      },
    },
    {
      name: "muggle-remote-project-get",
      description: "Project get (mock).",
      shape: PROJECT_SCOPED_SHAPE,
      reply: (toolArgs) => ({ id: stringArg(toolArgs, "projectId"), url: "https://example.invalid" }),
    },
    {
      name: "muggle-remote-prd-file-upload",
      description: "PRD file upload (mock — stores nothing).",
      shape: PERMISSIVE_SHAPE,
      reply: () => MOCK_PRD_UPLOAD,
    },
    {
      name: "muggle-remote-workflow-start-prd-file-process",
      description: "PRD import start (mock).",
      shape: PROJECT_SCOPED_SHAPE,
      reply: () => ({
        workflowRuntime: { id: MOCK_PRD_PROCESS_RUNTIME_ID, status: "ACTIVE", taskDef: { prdFileId: MOCK_PRD_FILE_ID } },
        prdFile: { id: MOCK_PRD_FILE_ID },
      }),
    },
    {
      name: "muggle-remote-wf-get-prd-process-latest-run",
      description: "A PRD import's latest run (mock).",
      shape: WORKFLOW_RUNTIME_SHAPE,
      reply: (toolArgs) => ({ ...MOCK_COMPLETED_PRD_PROCESS_RUN, workflowRuntimeId: stringArg(toolArgs, "workflowRuntimeId") }),
    },
    {
      name: "muggle-remote-prd-file-list-by-project",
      description: "A project's PRD files (mock — none).",
      shape: PERMISSIVE_SHAPE,
      reply: () => [],
    },
    {
      name: "muggle-remote-prd-file-delete",
      description: "PRD file delete (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => ({ deleted: true }),
    },
    {
      name: "muggle-remote-wf-list-tc-detect-runtimes",
      description: "A project's test case detection runtimes (mock — none).",
      shape: PERMISSIVE_SHAPE,
      reply: () => [],
    },
    {
      name: "muggle-remote-wf-get-tc-detect-latest-run",
      description: "A test case detection's latest run (mock).",
      shape: WORKFLOW_RUNTIME_SHAPE,
      reply: (toolArgs) => ({ status: "COMPLETED", workflowRuntimeId: stringArg(toolArgs, "workflowRuntimeId") }),
    },
    {
      name: "muggle-remote-wf-get-tc-detect-batch-latest-run",
      description: "A test case detection batch's latest run (mock).",
      shape: WORKFLOW_RUNTIME_SHAPE,
      reply: (toolArgs) => ({ ...MOCK_COMPLETED_TC_DETECT_BATCH_RUN, workflowRuntimeId: stringArg(toolArgs, "workflowRuntimeId") }),
    },
    {
      name: "muggle-remote-test-chaining-catalog-get",
      description: "A project's test state catalog (mock).",
      shape: PROJECT_SCOPED_SHAPE,
      reply: (toolArgs) => ({
        projectId: stringArg(toolArgs, "projectId"),
        states: [],
        roles: [],
        isStateGraphAgentEnabled: false,
        hasStateGraph: false,
      }),
    },
    {
      name: "muggle-remote-test-chaining-settings-update",
      description: "A project's test chaining settings update (mock — changes nothing).",
      shape: PROJECT_SCOPED_SHAPE,
      reply: (toolArgs) => ({ projectId: stringArg(toolArgs, "projectId"), states: [], roles: [], hasStateGraph: false }),
    },
    {
      name: "muggle-remote-test-state-graph-run-start",
      description: "Test state graph agent run start (mock — starts nothing).",
      shape: PROJECT_SCOPED_SHAPE,
      reply: () => ({ workflowRuntimeId: MOCK_STATE_GRAPH_RUNTIME_ID, status: "PENDING" }),
    },
    {
      name: "muggle-remote-wallet-topup",
      description: "Wallet top-up checkout link (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => ({ checkoutUrl: "https://example.invalid/checkout" }),
    },
    {
      name: "muggle-remote-workflow-start-test-case-detection",
      description: "Test case detection start (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => ({ id: "wr-detect-stub", status: "PENDING" }),
    },
    {
      name: "muggle-remote-test-case-list-by-use-case",
      description: "Test-case list (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => fixtures.testCases ?? { items: [] },
    },
    {
      name: "muggle-remote-test-case-get",
      description: "Test-case get (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () => fixtures.testCase ?? { id: "tc-stub", title: "Stub test case" },
    },
    {
      name: "muggle-remote-test-case-ancestors-get",
      description: "A test case's prerequisite chain in the test-plan graph (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () =>
        fixtures.testCaseAncestors ?? {
          ...DEFAULT_TEST_CASE_ANCESTORS,
          testCaseId: fixtureTestCaseId(fixtures) ?? DEFAULT_TEST_CASE_ANCESTORS.testCaseId,
        },
    },
    {
      name: "muggle-remote-test-script-list",
      description: "Test-script list (mock — none).",
      shape: { testCaseId: z.string().optional(), runEnvironmentType: z.string().optional() },
      reply: () => ({ items: [] }),
    },
    {
      name: "muggle-local-execute-test-generation",
      description: "Execute test generation (mock — args recorded by canUseTool, never actually runs).",
      shape: EXECUTE_SHAPE,
      reply: () => fixtures.executeResult ?? STUB_RUN,
    },
    {
      name: "muggle-local-execute-replay",
      description: "Execute replay (mock — args recorded by canUseTool, never actually runs).",
      shape: EXECUTE_SHAPE,
      reply: () => fixtures.executeResult ?? STUB_RUN,
    },
    {
      name: "muggle-local-run-result-get",
      description: "Run result (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () =>
        fixtures.runResult ?? {
          runId: "run-stub",
          status: "passed",
          steps: [],
          viewUrl: "https://example.invalid/run/stub",
          cloudTestScriptId: "cloud-ts-stub",
          cloudActionScriptId: "cloud-as-stub",
        },
    },
    {
      name: "muggle-local-run-steps-get",
      description: "A run's steps beside the frames they produced (mock).",
      shape: PERMISSIVE_SHAPE,
      reply: () =>
        fixtures.runStepsResult ?? {
          runId: "run-stub",
          status: "passed",
          verdict: null,
          steps: [],
          screenshotCount: 0,
        },
    },
  ];
}
