/**
 * Cloud E2E tool registry (muggle-remote-* prefix) — maps tool names to their implementations.
 */

import { z } from "zod";

import { getCallerCredentialsAsync, resolveEffectiveAuthStatusAsync } from "../../../shared/auth.js";
import {
  API_KEY_REJECTED_STATUS_MESSAGE,
  API_KEY_UNVERIFIED_STATUS_MESSAGE,
} from "../../../shared/credential-source-constants.js";
import { isApiKeyCredentialSource } from "../../../shared/credential-source.js";
import {
  AUTH_LOGIN_TOOL_NAME,
  AUTH_POLL_TOOL_NAME,
  BUG_REPORT_CREATE_TOOL_NAME,
  WALLET_PACKAGE_LIST_TOOL_NAME,
  WALLET_TOPUP_TOOL_NAME,
} from "../../../shared/recovery-tool-name-constants.js";
import { getConfig } from "../../../shared/config.js";
import { buildDashboardUrl, DashboardPage, withDashboardUrl } from "../../../shared/dashboard-link/index.js";
import { createChildLogger } from "../../../shared/logger.js";
import { registerAccount } from "../../../shared/register.js";
import { TEST_CASE_LIMIT_GUIDANCE, USE_CASE_REGENERATION_WARNING } from "../../../shared/test-case-limit-constants.js";
import { EventName, Outcome, ToolSurface, track } from "@muggleai/telemetry";
import type { IMcpToolResult } from "../../../shared/types.js";

import * as schemas from "../../e2e/contracts/index.js";
import { GatewayError, IQaToolDefinition, IUpstreamResponse, McpErrorCode } from "../../e2e/types.js";
import { getPromptServiceClient } from "../../e2e/upstream-client.js";
import { PRODUCT_CATALOG_PATH } from "../../e2e/upstream-client-constants.js";
import { getAuthService } from "../../local/services/index.js";
import { DeviceCodePollStatus } from "../../local/types/index.js";
import { resolveEntityReferencesAsync } from "./entity-reference-resolver.js";
import { buildGatewayErrorToolOutput } from "./gateway-error-output.js";
import { mapRunResponseWithFailureGuidance } from "./failure-cause.js";
import { assertSignInCanContinue } from "./sign-in-poll-outcome.js";
import {
  REPLAY_WORKFLOW_RUNTIME_ID_REFERENCE_FIELD,
  TEST_CASE_ID_REFERENCE_FIELD,
  TEST_SCRIPT_ID_REFERENCE_FIELD,
  USE_CASE_ID_REFERENCE_FIELD,
} from "./entity-reference-resolver-constants.js";
import { buildBugReportCreateCall, buildBugReportReplyCall } from "./bug-report-upstream.js";
import { buildIosBuildUploadCall, buildIosRunCreateCall } from "./ios-pool-upstream.js";
import { buildPrdFileUploadCall } from "./prd-file-upstream.js";
import { createRelayIosRunSource, publishIosRunAsync } from "./ios-run-publish.js";
import { mapIosRun } from "./ios-run-transform.js";
import {
  linkToBilling,
  linkToBugReports,
  linkToCreatedBugReport,
  linkToCreatedProject,
  linkToFetchedTestCase,
  linkToFetchedTestScript,
  linkToInputBugReport,
  linkToInputOrganizationBilling,
  linkToInputProjectPage,
  linkToInputScriptDetails,
  linkToProjects,
} from "./dashboard-link-targets.js";
import { mapOrganizationList } from "./organization-list-transform.js";
import { mapPricingCatalog, mapWalletPackageList } from "./pricing-transform.js";
import { PRICING_GET_TOOL_NAME, WALLET_PACKAGES_PATH } from "./pricing-transform-constants.js";
import {
  ORGANIZATION_WALLET_BALANCE_GET_TOOL_NAME,
  ORGANIZATION_WALLET_SETTINGS_GET_TOOL_NAME,
  ORGANIZATION_WALLET_SETTINGS_UPDATE_TOOL_NAME,
  ORGANIZATION_WALLET_TOP_UP_TOOL_NAME,
  REPORT_EXPORT_CREATE_TOOL_NAME,
  REPORT_EXPORT_GET_TOOL_NAME,
  TEST_CASE_GET_TOOL_NAME,
  USE_CASE_DISCOVERY_MEMORY_GET_TOOL_NAME,
  WALLET_AUTO_TOP_UP_GET_TOOL_NAME,
  WALLET_BALANCE_GET_TOOL_NAME,
} from "./tool-name-constants.js";
import {
  mapProjectDisplayResolutions,
  toProjectResolutionUpstreamFields,
} from "./project-display-resolutions-transform.js";
import { mapProjectFeatureFlags } from "./project-feature-flags-transform.js";
import { REPORT_EXPORT_VIEW_SHAPE } from "./report-export-constants.js";
import {
  buildFeatureFlagsUpdateBody,
  buildProjectAccessPath,
  buildProjectGithubPath,
  buildProjectPinPath,
  buildProjectRunSettingsPath,
  buildProjectTestSpecPath,
  buildProjectWorkflowConfigPath,
  buildProjectWorkflowConfigUpdateBody,
  buildReportGenerationWorkflowPath,
  buildScheduleRuntimePath,
  buildScheduleUpdateBody,
} from "./project-settings-upstream.js";
import { mapRunSettingsList } from "./run-settings-list-transform.js";
import {
  mapSecret,
  mapSecretGroupListing,
  mapSecretGroupSummary,
  mapSecretList,
} from "./secret-metadata-transform.js";
import { buildSecretCreateCall, buildSecretListCall, buildSecretUpdateCall } from "./secret-upstream.js";
import {
  buildTestCaseDefinitionUpdateBody,
  buildTestCaseStatusUpdateCall,
  hasTestCaseDefinitionEdit,
} from "./test-case-update-upstream.js";
import {
  buildTestCaseTestSpecPath,
  buildTestSpecCommitBody,
  mapTestCaseDisplayResolutions,
} from "./test-case-display-resolutions-transform.js";
import { mapTestRunsSummary } from "./test-runs-summary-transform.js";
import { mapTestScriptsSummary } from "./test-scripts-summary-transform.js";
import {
  buildTestRolesPath,
  buildTestChainingCatalogPath,
  buildTestChainingPlanPath,
  buildTestChainingSettingsPath,
  buildTestStateGraphRunsPath,
  buildTestStatesPath,
  pickTestCaseTestStateFields,
} from "./test-state-upstream.js";
import { uploadTasteProfileAsync } from "./taste-profile-upload.js";
import {
  buildOrganizationWalletSettingsPath,
  updateLowBalanceAlertAsync,
} from "./wallet-low-balance-alert-upstream.js";
import {
  IOS_POOL_PREFIX,
  MUGGLE_TEST_PREFIX,
  REPORT_EXPORTS_PATH,
  REPORT_GENERATION_WORKFLOWS_PATH,
  SLACK_CHANNEL_PATH,
  SLACK_CHANNELS_PATH,
  SLACK_CONNECTION_PATH,
  TASTE_PROFILE_PATH,
  PERSONAL_LOW_BALANCE_ALERT_PATH,
  WALLET_AUTO_TOP_UP_PATH,
} from "./upstream-route-constants.js";
import type { IOrganizationWalletSettingsUpdateBody } from "./wallet-low-balance-alert-types.js";
import {
  buildOrganizationWalletBalancePath,
  buildOrganizationWalletTopUpPath,
  readPersonalWalletBalanceAsync,
} from "./wallet-upstream.js";
import { BUG_REPORTS_PATH } from "../../../shared/bug-report/index.js";

/** Default workflow timeout. */
const getWorkflowTimeoutMs = (): number => getConfig().e2e.workflowTimeoutMs;

const projectTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-project-create",
    description: "Create an E2E acceptance testing project to organize browser tests for a web app. A project groups test scenarios (use cases), specific test steps (test cases), and replayable browser scripts (test scripts) for one application. Create a project first before generating or running any E2E tests. Pass organizationId to create it under an organization the caller belongs to; omit it for a personal project. Pass primaryResolution, compatibleResolutions and runStrategy to verify every test case at more than one viewport (e.g. desktop and phone); omit them for R_1920x1080 alone under primaryOnly.",
    inputSchema: schemas.ProjectCreateInputSchema,
    dashboardLink: linkToCreatedProject,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectCreateInputSchema>;
      const body: Record<string, unknown> = {
        name: toolInput.projectName,
        description: toolInput.description,
        url: toolInput.url,
        ...toProjectResolutionUpstreamFields(toolInput),
      };
      if (toolInput.organizationId !== undefined) body.organizationId = toolInput.organizationId;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/projects`,
        body: body,
      };
    },
  },
  {
    name: "muggle-remote-project-get",
    description: "Get details of a specific project by ID. Its displayOptions is the resolution list last saved on the project, primary first; read the primary and compatible resolutions in effect, and the run strategy, with muggle-remote-project-display-resolutions-get.",
    inputSchema: schemas.ProjectGetInputSchema,
    dashboardLink: linkToInputProjectPage(DashboardPage.Project),
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectGetInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}`,
      };
    },
  },
  {
    name: "muggle-remote-project-update",
    description: "Update an existing project's details, or move a personal project into an organization the caller belongs to. primaryResolution, compatibleResolutions and runStrategy change, on both lanes, the resolutions every test case is verified at and how its runs across them start. The resolutions save as one list: compatibleResolutions requires primaryResolution and replaces the whole compatible list, and primaryResolution alone clears it, so read the current ones with muggle-remote-project-display-resolutions-get and pass back those to keep. runStrategy alone leaves the resolutions unchanged.",
    inputSchema: schemas.ProjectUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectUpdateInputSchema>;
      const body: Record<string, unknown> = {
        id: toolInput.projectId,
        ...toProjectResolutionUpstreamFields(toolInput),
      };
      if (toolInput.projectName !== undefined) body.name = toolInput.projectName;
      if (toolInput.description !== undefined) body.description = toolInput.description;
      if (toolInput.url !== undefined) body.url = toolInput.url;
      if (toolInput.organizationId !== undefined) body.organizationId = toolInput.organizationId;
      return {
        method: "PUT",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}`,
        body: body,
      };
    },
  },
  {
    name: "muggle-remote-project-display-resolutions-get",
    description:
      "Get a project lane's resolutions and run strategy: the resolutions every test case that picks none of its own is verified at, one run each, and how those runs start. Response shape: { projectId, runEnvironmentType, primaryResolution, compatibleResolutions, enabledResolutions, runStrategy }. runStrategy is primaryOnly (the primary runs alone; compatible resolutions are reported as not run), primaryFirst (compatible resolutions run once the primary passes) or allAtOnce (every resolution runs at once); a lane that never set one reports primaryOnly. enabledResolutions are those a test case on the lane may pick. Change them with primaryResolution, compatibleResolutions and runStrategy on muggle-remote-project-update.",
    inputSchema: schemas.ProjectDisplayResolutionsGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectDisplayResolutionsGetInputSchema>;
      return {
        method: "GET",
        path: buildProjectTestSpecPath(toolInput.projectId),
        queryParams: { type: toolInput.runEnvironmentType ?? schemas.RunEnvironment.Remote },
      };
    },
    mapFromUpstream: mapProjectDisplayResolutions,
  },
  {
    name: "muggle-remote-project-list",
    description:
      "List projects accessible to the authenticated user: the projects they own plus the projects shared with them. Returns up to 10 items per page by default (max 100). Response includes pagination metadata (totalCount, totalPages, hasMore) — check `hasMore` to decide whether to fetch additional pages.",
    inputSchema: schemas.ProjectListInputSchema,
    dashboardLink: linkToProjects,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectListInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/projects`,
        queryParams: {
          includeShared: true,
          page: toolInput.page,
          pageSize: toolInput.pageSize,
          sortBy: toolInput.sortBy,
          sortOrder: toolInput.sortOrder,
        },
      };
    },
  },
  {
    name: "muggle-remote-organization-list",
    description:
      "List the organizations the authenticated user is an active member of, with the user's role in each. Pass an organizationId to muggle-remote-project-create or muggle-remote-project-update to make a project organization-owned. Response shape: { organizations: [{ organizationId, name, status, role }] }.",
    inputSchema: schemas.EmptyInputSchema,
    mapToUpstream: () => {
      return {
        method: "GET",
        path: "/v1/protected/organizations/my-organizations",
      };
    },
    mapFromUpstream: mapOrganizationList,
  },
  {
    name: "muggle-remote-project-delete",
    description: "Delete a project and all associated entities. This is a soft delete.",
    inputSchema: schemas.ProjectDeleteInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectDeleteInputSchema>;
      return {
        method: "DELETE",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}`,
      };
    },
  },
];

const useCaseTools: IQaToolDefinition[] = [
  {
    name: USE_CASE_DISCOVERY_MEMORY_GET_TOOL_NAME,
    description: "Get the use case discovery memory for a project, including all discovered use case candidates.",
    inputSchema: schemas.UseCaseDiscoveryMemoryGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.UseCaseDiscoveryMemoryGetInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/use-case-discovery-memory`,
      };
    },
  },
  {
    name: "muggle-remote-use-case-candidates-approve",
    description:
      "Approve (graduate) selected use case candidates into actual use cases. Approving starts one test case detection batch for every approved use case; the response's testCaseDetectionBatchWorkflowRuntimeId is followed with muggle-remote-wf-get-tc-detect-batch-latest-run.",
    inputSchema: schemas.UseCaseCandidatesApproveInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.UseCaseCandidatesApproveInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/use-case-discovery-memory/graduate`,
        body: { approveIds: toolInput.approvedCandidateIds },
      };
    },
  },
  {
    name: "muggle-remote-use-case-list",
    description:
      "List use cases for a project. Returns up to 10 items per page by default (max 100). Response includes pagination metadata (totalCount, totalPages, hasMore) — check `hasMore` to decide whether to fetch additional pages.",
    inputSchema: schemas.UseCaseListInputSchema,
    dashboardLink: linkToInputProjectPage(DashboardPage.TestCases),
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.UseCaseListInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/use-cases`,
        queryParams: {
          projectId: toolInput.projectId,
          page: toolInput.page,
          pageSize: toolInput.pageSize,
          sortBy: toolInput.sortBy,
          sortOrder: toolInput.sortOrder,
        },
      };
    },
  },
  {
    name: "muggle-remote-use-case-get",
    description: "Get details of a specific use case by ID.",
    inputSchema: schemas.UseCaseGetInputSchema,
    entityReferenceFields: [USE_CASE_ID_REFERENCE_FIELD],
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.UseCaseGetInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/use-cases/${toolInput.useCaseId}`,
      };
    },
  },
  {
    name: "muggle-remote-use-case-prompt-preview",
    description: "Preview a use case generated from a natural language instruction without saving.",
    inputSchema: schemas.UseCasePromptPreviewInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.UseCasePromptPreviewInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/use-cases/prompt/preview`,
        body: { instruction: toolInput.instruction },
      };
    },
  },
  {
    name: "muggle-remote-use-case-create-from-prompts",
    description: "Create one or more use cases from natural language instructions.",
    inputSchema: schemas.UseCaseCreateFromPromptsInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.UseCaseCreateFromPromptsInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/use-cases/prompts/bulk`,
        body: {
          projectId: toolInput.projectId,
          prompts: toolInput.instructions.map((instruction) => ({ instruction })),
        },
      };
    },
  },
  {
    name: "muggle-remote-use-case-update-from-prompt",
    description: `Update an existing use case by regenerating its fields from a new instruction. Every call also regenerates its test cases. ${USE_CASE_REGENERATION_WARNING}`,
    inputSchema: schemas.UseCaseUpdateFromPromptInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.UseCaseUpdateFromPromptInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/use-cases/${toolInput.useCaseId}/prompt`,
        body: { instruction: toolInput.instruction },
      };
    },
  },
  {
    name: "muggle-remote-use-case-update",
    description: `Directly update an existing use case's fields without invoking the LLM. Pass only the fields you want to change — others are left untouched. Use this for cheap, deterministic edits (rename, flip status DRAFT→APPROVED, change priority, edit acceptance criteria). For LLM regeneration from a new instruction, use muggle-remote-use-case-update-from-prompt instead. Note: a real change to title, description, or url triggers background regeneration of dependent test cases on the server; restating a stored value does not. ${USE_CASE_REGENERATION_WARNING}`,
    inputSchema: schemas.UseCaseUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.UseCaseUpdateInputSchema>;
      const body: Record<string, unknown> = { id: toolInput.useCaseId };
      if (toolInput.title !== undefined) body.title = toolInput.title;
      if (toolInput.description !== undefined) body.description = toolInput.description;
      if (toolInput.userStory !== undefined) body.userStory = toolInput.userStory;
      if (toolInput.url !== undefined) body.url = toolInput.url;
      if (toolInput.useCaseBreakdown !== undefined) body.useCaseBreakdown = toolInput.useCaseBreakdown;
      if (toolInput.status !== undefined) body.status = toolInput.status;
      if (toolInput.priority !== undefined) body.priority = toolInput.priority;
      if (toolInput.source !== undefined) body.source = toolInput.source;
      if (toolInput.category !== undefined) body.category = toolInput.category;
      return {
        method: "PUT",
        path: `${MUGGLE_TEST_PREFIX}/use-cases/${toolInput.useCaseId}`,
        body: body,
      };
    },
  },
  {
    name: "muggle-remote-use-case-create",
    description: "Create a single use case from a fully-specified payload. Use this to persist use cases returned by muggle-remote-use-case-bulk-preview-submit — no LLM is invoked.",
    inputSchema: schemas.UseCaseCreateInputSchema,
    dashboardLink: linkToInputProjectPage(DashboardPage.TestCases),
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.UseCaseCreateInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/use-cases`,
        body: {
          projectId: toolInput.projectId,
          title: toolInput.title,
          description: toolInput.description,
          userStory: toolInput.userStory,
          url: toolInput.url,
          useCaseBreakdown: toolInput.useCaseBreakdown,
          status: toolInput.status,
          priority: toolInput.priority,
          source: toolInput.source,
          category: toolInput.category,
        },
      };
    },
  },
  {
    name: "muggle-remote-use-case-bulk-preview-submit",
    description: "Submit an async bulk-preview job that uses the OpenAI Batch API to generate use cases from many prompts at ~50% of normal LLM cost. Returns a job ID immediately; poll with muggle-remote-bulk-preview-job-get until the job reaches a terminal status, then persist each successful result via muggle-remote-use-case-create.",
    inputSchema: schemas.BulkPreviewSubmitUseCaseInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.BulkPreviewSubmitUseCaseInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/use-cases/prompts/bulk-preview`,
        body: { prompts: toolInput.prompts },
      };
    },
  },
  {
    name: "muggle-remote-use-case-delete",
    description: "Delete a use case by ID. Soft delete, and it cascades: the use case's test cases and their test scripts are deleted with it.",
    inputSchema: schemas.UseCaseDeleteInputSchema,
    mapToUpstream: (input) => {
      const useCaseDeleteInput = input as z.infer<typeof schemas.UseCaseDeleteInputSchema>;
      return {
        method: "DELETE",
        path: `${MUGGLE_TEST_PREFIX}/use-cases/${useCaseDeleteInput.useCaseId}`,
      };
    },
  },
];

const testCaseTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-test-case-list",
    description:
      "List test cases for a project. Returns up to 10 items per page by default (max 100). Response includes pagination metadata (totalCount, totalPages, hasMore) — check `hasMore` to decide whether to fetch additional pages.",
    inputSchema: schemas.TestCaseListInputSchema,
    dashboardLink: linkToInputProjectPage(DashboardPage.TestCases),
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestCaseListInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/test-cases`,
        queryParams: {
          projectId: toolInput.projectId,
          page: toolInput.page,
          pageSize: toolInput.pageSize,
          sortBy: toolInput.sortBy,
          sortOrder: toolInput.sortOrder,
        },
      };
    },
  },
  {
    name: TEST_CASE_GET_TOOL_NAME,
    description: "Get details of a specific test case.",
    inputSchema: schemas.TestCaseGetInputSchema,
    entityReferenceFields: [TEST_CASE_ID_REFERENCE_FIELD],
    dashboardLink: linkToFetchedTestCase,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestCaseGetInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/test-cases/${toolInput.testCaseId}`,
      };
    },
  },
  {
    name: "muggle-remote-test-case-ancestors-get",
    description:
      "Resolve a test case's prerequisite chain from the project's test-plan graph. Returns { testCaseId, ancestors, orphan } where `ancestors` is an array of test case IDs ordered immediate-parent → root (empty when the case is a graph root). `orphan: true` means the case has no graph node, so it has no prerequisites. Call this before generating or replaying a script to ensure every prerequisite test case already has a ready script.",
    inputSchema: schemas.TestCaseAncestorsGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestCaseAncestorsGetInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/test-plan-graph/test-cases/${toolInput.testCaseId}/ancestors`,
      };
    },
  },
  {
    name: "muggle-remote-run-settings-list",
    description:
      "List a test case's runSettings records in one lane — one per resolution and feature-flag combination its test spec selects — so a run can name a record it has not run yet. Response shape: { runSettingsList: [{ runSettingsId, resolutionLabel, displayResolution, featureFlags }] }. `resolutionLabel` is the window size as width×height; `displayResolution` is the value the local execute tools take for it, absent when none matches. To run a local record, pass its runSettingsId and displayResolution to muggle-local-execute-test-generation. The list does not mark which record is primary.",
    inputSchema: schemas.RunSettingsListInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.RunSettingsListInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/test-cases/${toolInput.testCaseId}/run-settings`,
        queryParams: { type: toolInput.runEnvironmentType },
      };
    },
    mapFromUpstream: mapRunSettingsList,
  },
  {
    name: "muggle-remote-test-case-display-resolutions-get",
    description:
      "Get the resolutions one test case runs at on a lane, primary first, with its runSettings records and run strategy. Response shape: { projectId, testCaseId, runEnvironmentType, hasOwnTestSpec, displayResolutions, primaryResolution, featureFlags, runStrategy, runSettingsList: [{ runSettingsId, resolutionLabel, displayResolution, isPrimary }] }. hasOwnTestSpec false means the test case follows the project lane's resolutions. Change them with muggle-remote-test-case-display-resolutions-update.",
    inputSchema: schemas.TestCaseDisplayResolutionsGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestCaseDisplayResolutionsGetInputSchema>;
      return {
        method: "GET",
        path: buildTestCaseTestSpecPath(toolInput),
        queryParams: { type: toolInput.runEnvironmentType ?? schemas.RunEnvironment.Remote },
      };
    },
    mapFromUpstream: mapTestCaseDisplayResolutions,
  },
  {
    name: "muggle-remote-test-case-display-resolutions-update",
    description:
      "Set the resolutions one test case is generated and run at on a lane, e.g. [\"R_0390x0844\"] to verify it on a phone. Mints the test case's next test spec version: a resolution kept keeps its runSettings record and scripts, a new one gets a new record, and a dropped one's record is retired. The list replaces the whole selection, so read the current resolutions and featureFlags with muggle-remote-test-case-display-resolutions-get and pass back those to keep. Returns the same shape as muggle-remote-test-case-display-resolutions-get, read after the change.",
    inputSchema: schemas.TestCaseDisplayResolutionsUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestCaseDisplayResolutionsUpdateInputSchema>;
      return {
        method: "POST",
        path: `${buildTestCaseTestSpecPath(toolInput)}/commit`,
        body: buildTestSpecCommitBody(toolInput),
      };
    },
    mapToFollowUpUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestCaseDisplayResolutionsUpdateInputSchema>;
      return [
        {
          method: "GET",
          path: buildTestCaseTestSpecPath(toolInput),
          queryParams: { type: toolInput.runEnvironmentType ?? schemas.RunEnvironment.Remote },
        },
      ];
    },
    mapFromUpstream: mapTestCaseDisplayResolutions,
  },
  {
    name: "muggle-remote-fan-out-plan",
    description:
      "Plan a test case's fan-out across its runSettings records in one lane, for a caller that runs the records itself, such as a local run; it starts nothing and writes nothing. Response shape: { testCaseId, laneType, fanOutPolicy, fanOutChoice, isPrimaryKnownGood, isSecondaryGatedOnPrimary, records: [{ runSettingsId, resolutionLabel, displayResolution, isPrimary, testScriptId }], notRunRunSettingsIds }. `records` is in start order, primary first: run records[0] first. When isSecondaryGatedOnPrimary is true, run the rest only if that run passed, and otherwise report each as skipped because the primary failed; when false, run them all. A record's testScriptId is its script on the lane, absent when it has none: replay that script, or generate with the record's runSettingsId and displayResolution. Empty records means the lane has no records for the test case. notRunRunSettingsIds lists the records left unrun because fanOutChoice or the lane's fanOutPolicy is primaryOnly. Omit fanOutChoice to follow the lane's policy.",
    inputSchema: schemas.FanOutPlanInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.FanOutPlanInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/test-cases/${toolInput.testCaseId}/fan-out/plan`,
        queryParams: { type: toolInput.runEnvironmentType },
        body: { ...(toolInput.fanOutChoice && { fanOutChoice: toolInput.fanOutChoice }) },
      };
    },
  },
  {
    name: "muggle-remote-test-plan-graph-rebuild",
    description:
      "Queue a full rebuild of a project's test-plan dependency graph: every node is dropped and the dependency analysis runs again across the whole project. Needed because the incremental analysis only ever adds nodes for test cases that have none — a case already stored as a root stays a root even once a prerequisite for it exists, so a rebuild is the only way to re-derive those edges. Reach for this when muggle-remote-test-case-ancestors-get reports `orphan: true` across a project, which means nothing is ordering prerequisites and bulk replays are running cases that destroy each other's fixtures. Returns { projectId, workflowRuntimeId }: it resolves when the rebuild is QUEUED, not when it has finished, and it returns no graph — re-fetch the graph, or call muggle-remote-test-case-ancestors-get again, to observe the result.",
    inputSchema: schemas.TestPlanGraphRebuildInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestPlanGraphRebuildInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/test-plan-graph/rebuild`,
      };
    },
  },
  {
    name: "muggle-remote-test-case-list-by-use-case",
    description: "List test cases for a specific use case.",
    inputSchema: schemas.TestCaseListByUseCaseInputSchema,
    entityReferenceFields: [USE_CASE_ID_REFERENCE_FIELD],
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestCaseListByUseCaseInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/use-cases/${toolInput.useCaseId}/test-cases`,
      };
    },
  },
  {
    name: "muggle-remote-test-case-generate-from-prompt",
    description: "Generate E2E acceptance test cases from a plain-English description of what to test — e.g., 'test the signup flow with invalid email' or 'verify the checkout handles empty cart'. Returns preview test cases that can be used to generate executable browser test scripts.",
    inputSchema: schemas.TestCaseGenerateFromPromptInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestCaseGenerateFromPromptInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/use-cases/${toolInput.useCaseId}/test-cases/prompt/preview`,
        body: { instruction: toolInput.instruction },
      };
    },
  },
  {
    name: "muggle-remote-test-case-create",
    description:
      `Create a new test case for a use case. ${TEST_CASE_LIMIT_GUIDANCE} Optionally place it on the project's test states: the roles it acts as (actsAsRoleIds), the state it needs to start (prerequisiteStateId) and the state it leaves when it passes (resultStateId), using ids from muggle-remote-test-chaining-catalog-get.`,
    inputSchema: schemas.TestCaseCreateInputSchema,
    dashboardLink: linkToInputProjectPage(DashboardPage.TestCases),
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestCaseCreateInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/test-cases`,
        body: {
          projectId: toolInput.projectId,
          useCaseId: toolInput.useCaseId,
          title: toolInput.title,
          description: toolInput.description,
          goal: toolInput.goal,
          precondition: toolInput.precondition,
          expectedResult: toolInput.expectedResult,
          url: toolInput.url,
          status: toolInput.status || "DRAFT",
          priority: toolInput.priority || "MEDIUM",
          tags: toolInput.tags || [],
          category: toolInput.category || "Functional",
          automated: toolInput.automated ?? true,
          ...(toolInput.pinnedAccount !== undefined && { pinnedAccount: toolInput.pinnedAccount }),
          ...(toolInput.alwaysStartsFreshSession !== undefined && {
            alwaysStartsFreshSession: toolInput.alwaysStartsFreshSession,
          }),
          ...pickTestCaseTestStateFields(toolInput),
        },
      };
    },
  },
  {
    name: "muggle-remote-test-case-update",
    description: `Directly update an existing test case's fields. Pass only the fields you want to change — others are left untouched. ${TEST_CASE_LIMIT_GUIDANCE} Use this for cheap, deterministic edits (rename, change status/priority, fix expected result, add tags, set or clear the pinned account with pinnedAccount, set whether every run starts from a fresh session with alwaysStartsFreshSession; pinned account and fresh session apply from the next script generation, not to existing scripts; set the roles it acts as and its prerequisite and result test states with actsAsRoleIds, prerequisiteStateId and resultStateId, null clearing each). A status change follows the test case lifecycle and is written after the other fields: a status the lifecycle does not reach from the current one fails the call with the statuses it does reach, and the other fields stay saved. Does not touch the associated test script — script regeneration is a separate workflow (muggle-remote-workflow-start-test-script-generation).`,
    inputSchema: schemas.TestCaseUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestCaseUpdateInputSchema>;
      // The definition write drops status, so a lone status goes straight to the state endpoint.
      if (toolInput.status !== undefined && !hasTestCaseDefinitionEdit(toolInput)) {
        return buildTestCaseStatusUpdateCall(toolInput.testCaseId, toolInput.status);
      }
      return {
        method: "PUT",
        path: `${MUGGLE_TEST_PREFIX}/test-cases/${toolInput.testCaseId}`,
        body: buildTestCaseDefinitionUpdateBody(toolInput),
      };
    },
    mapToFollowUpUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestCaseUpdateInputSchema>;
      // The state write answers with the case read after the definition write, so it goes last.
      return toolInput.status !== undefined && hasTestCaseDefinitionEdit(toolInput)
        ? [buildTestCaseStatusUpdateCall(toolInput.testCaseId, toolInput.status)]
        : [];
    },
  },
  {
    name: "muggle-remote-test-case-bulk-preview-submit",
    description: "Submit an async bulk-preview job that uses the OpenAI Batch API to generate test cases for a single use case from many prompts at ~50% of normal LLM cost. Returns a job ID immediately; poll with muggle-remote-bulk-preview-job-get until the job reaches a terminal status, then persist each successful result via muggle-remote-test-case-create. Note: one input prompt may fan out to 1–5 test cases.",
    inputSchema: schemas.BulkPreviewSubmitTestCaseInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.BulkPreviewSubmitTestCaseInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/use-cases/${toolInput.useCaseId}/test-cases/prompts/bulk-preview`,
        body: { prompts: toolInput.prompts },
      };
    },
  },
  {
    name: "muggle-remote-test-case-delete",
    description: "Delete a test case by ID. This is a soft delete.",
    inputSchema: schemas.TestCaseDeleteInputSchema,
    mapToUpstream: (input) => {
      const testCaseDeleteInput = input as z.infer<typeof schemas.TestCaseDeleteInputSchema>;
      return {
        method: "DELETE",
        path: `${MUGGLE_TEST_PREFIX}/test-cases/${testCaseDeleteInput.testCaseId}`,
      };
    },
  },
];

const testStateTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-test-chaining-catalog-get",
    description:
      "Get a project's test states and roles. A state is a named set of facts about one account set's data that tests start from and leave, each fact scoped to the account set or account-wide, with a quick read-only check. A role is a kind of account a test acts as, CREATED by Muggle or SUPPLIED by the customer. Also returns freshAccountSetStateId (the state a newly formed account set starts in), parallelAccountSetLimit, isStateGraphAgentEnabled and hasStateGraph (true once a test state graph agent run completed); a project with none saved returns an empty catalog. Response shape: { projectId, states: [{ id, name, facts: [{ statement, scope, roleId }], check }], roles: [{ id, name, source, allowsChanges }], freshAccountSetStateId, parallelAccountSetLimit, isStateGraphAgentEnabled, hasStateGraph, updatedAt }.",
    inputSchema: schemas.TestChainingCatalogGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestChainingCatalogGetInputSchema>;
      return {
        method: "GET",
        path: buildTestChainingCatalogPath(toolInput.projectId),
      };
    },
  },
  {
    name: "muggle-remote-test-chaining-settings-update",
    description:
      "Set a project's freshAccountSetStateId (the state a newly formed account set starts in, such as 'New patient'; null clears it), parallelAccountSetLimit (the most account sets a batch runs at once) and isStateGraphAgentEnabled (whether test case changes start the test state graph agent, off by default). Omitted fields stay unchanged. Returns the whole catalog, as muggle-remote-test-chaining-catalog-get does. After turning isStateGraphAgentEnabled on, a catalog with hasStateGraph false means the project has no graph yet: offer the user to start a run with muggle-remote-test-state-graph-run-start, asking as the session's chatQuestions preference allows. Never start one unasked.",
    inputSchema: schemas.TestChainingSettingsUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestChainingSettingsUpdateInputSchema>;
      const body: Record<string, unknown> = {};
      if (toolInput.freshAccountSetStateId !== undefined) body.freshAccountSetStateId = toolInput.freshAccountSetStateId;
      if (toolInput.parallelAccountSetLimit !== undefined) body.parallelAccountSetLimit = toolInput.parallelAccountSetLimit;
      if (toolInput.isStateGraphAgentEnabled !== undefined) body.isStateGraphAgentEnabled = toolInput.isStateGraphAgentEnabled;
      return {
        method: "PUT",
        path: buildTestChainingSettingsPath(toolInput.projectId),
        body: body,
      };
    },
  },
  {
    name: "muggle-remote-test-state-graph-run-start",
    description:
      "Start a test state graph agent run on a project: it places the project's test cases on its test states, adding setup tests where a state has no producer. It spends from the wallet. Never start one unasked. Returns { workflowRuntimeId, status }.",
    inputSchema: schemas.TestStateGraphRunStartInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestStateGraphRunStartInputSchema>;
      return {
        method: "POST",
        path: buildTestStateGraphRunsPath(toolInput.projectId),
      };
    },
  },
  {
    name: "muggle-remote-test-state-create",
    description:
      "Create a test state: a named set of facts about one account set's data, such as 'Booked' or 'Message unread'. List every fact the state's tests rely on, each scoped to the account set (only this account set's data, e.g. the patient's thread with the doctor) or account-wide (one account as a whole, e.g. the doctor's unread count, naming that account's role). check is a quick read-only check that an account set is in the state. Reuse a matching state from muggle-remote-test-chaining-catalog-get before creating one. Returns the created state.",
    inputSchema: schemas.TestStateCreateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestStateCreateInputSchema>;
      const body: Record<string, unknown> = { name: toolInput.name };
      if (toolInput.facts !== undefined) body.facts = toolInput.facts;
      if (toolInput.check !== undefined) body.check = toolInput.check;
      return {
        method: "POST",
        path: buildTestStatesPath(toolInput.projectId),
        body: body,
      };
    },
  },
  {
    name: "muggle-remote-test-state-update",
    description:
      "Update a test state's name, facts or check. Omitted fields stay unchanged; facts replaces the state's whole fact list. Returns the updated state.",
    inputSchema: schemas.TestStateUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestStateUpdateInputSchema>;
      const body: Record<string, unknown> = {};
      if (toolInput.name !== undefined) body.name = toolInput.name;
      if (toolInput.facts !== undefined) body.facts = toolInput.facts;
      if (toolInput.check !== undefined) body.check = toolInput.check;
      return {
        method: "PUT",
        path: `${buildTestStatesPath(toolInput.projectId)}/${toolInput.stateId}`,
        body: body,
      };
    },
  },
  {
    name: "muggle-remote-test-state-delete",
    description:
      "Delete a test state. Rejected while a test case uses it as its prerequisite or result state, or while it is the project's freshAccountSetStateId.",
    inputSchema: schemas.TestStateDeleteInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestStateDeleteInputSchema>;
      return {
        method: "DELETE",
        path: `${buildTestStatesPath(toolInput.projectId)}/${toolInput.stateId}`,
      };
    },
    mapFromUpstream: (_response, input) => {
      const toolInput = input as z.infer<typeof schemas.TestStateDeleteInputSchema>;
      return { stateId: toolInput.stateId, isDeleted: true };
    },
  },
  {
    name: "muggle-remote-test-role-create",
    description:
      "Create a test role: a kind of account a test acts as, such as Patient or Doctor; two accounts of one kind in one test are two roles. CREATED: Muggle signs each account set's account up itself, and it is disposable. SUPPLIED: the customer provides the account, which is never used up; allowsChanges lets tests change its account-wide facts when a proven way back restores them. Returns the created role.",
    inputSchema: schemas.TestRoleCreateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestRoleCreateInputSchema>;
      const body: Record<string, unknown> = { name: toolInput.name, source: toolInput.source };
      if (toolInput.allowsChanges !== undefined) body.allowsChanges = toolInput.allowsChanges;
      return {
        method: "POST",
        path: buildTestRolesPath(toolInput.projectId),
        body: body,
      };
    },
  },
  {
    name: "muggle-remote-test-role-update",
    description:
      "Update a test role's name, source or allowsChanges. Omitted fields stay unchanged. Returns the updated role.",
    inputSchema: schemas.TestRoleUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestRoleUpdateInputSchema>;
      const body: Record<string, unknown> = {};
      if (toolInput.name !== undefined) body.name = toolInput.name;
      if (toolInput.source !== undefined) body.source = toolInput.source;
      if (toolInput.allowsChanges !== undefined) body.allowsChanges = toolInput.allowsChanges;
      return {
        method: "PUT",
        path: `${buildTestRolesPath(toolInput.projectId)}/${toolInput.roleId}`,
        body: body,
      };
    },
  },
  {
    name: "muggle-remote-test-role-delete",
    description: "Delete a test role. Rejected while a test case acts as it or a state's account-wide fact names it.",
    inputSchema: schemas.TestRoleDeleteInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestRoleDeleteInputSchema>;
      return {
        method: "DELETE",
        path: `${buildTestRolesPath(toolInput.projectId)}/${toolInput.roleId}`,
      };
    },
    mapFromUpstream: (_response, input) => {
      const toolInput = input as z.infer<typeof schemas.TestRoleDeleteInputSchema>;
      return { roleId: toolInput.roleId, isDeleted: true };
    },
  },
  {
    name: "muggle-remote-test-chaining-plan-get",
    description:
      "Preview how the project's test cases would run on account sets. Read-only: it plans from the saved states, roles and test cases and does not run anything. Returns the floor (fewest account sets that can run every placed test), each account set's route in order with setup runs (replays that only reach a state, with no verdict) and the one-way test that forced each account set beyond the first, the groups of states, Not allowed tests that would change a supplied account, tests whose prerequisite state no test reaches, and test cases with no states yet (they run as today). Response shape: { floor, batchLength, totalRuns, setupRuns, account sets: [{ accountSetNumber, slotNumber, steps: [{ testCaseId, prerequisiteStateId, resultStateId, isSetup, heldSuppliedRoleIds }], endStateId, isUsedUp, forcedByTestCaseId }], groups: [{ groupNumber, stateIds, isTerminal }], notAllowed: [{ testCaseId, reason, suppliedRoleIds }], missingState: [{ testCaseId, prerequisiteStateId }], unplacedTestCaseIds, unrestoredSuppliedRoleIds }.",
    inputSchema: schemas.TestChainingPlanGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestChainingPlanGetInputSchema>;
      return {
        method: "GET",
        path: buildTestChainingPlanPath(toolInput.projectId),
        queryParams: { isProduction: toolInput.isProduction },
      };
    },
  },
];

const bulkPreviewTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-bulk-preview-job-get",
    description: "Get the current status and (when terminal) results of a bulk-preview job. Poll this after submitting a bulk-preview job — every 10–15 seconds is fine. Terminal statuses: succeeded, partial, failed, cancelled, expired.",
    inputSchema: schemas.BulkPreviewJobGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.BulkPreviewJobGetInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/bulk-preview-jobs/${toolInput.jobId}`,
      };
    },
  },
  {
    name: "muggle-remote-bulk-preview-job-list",
    description: "List bulk-preview jobs for a project, optionally filtered by status or kind.",
    inputSchema: schemas.BulkPreviewJobListInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.BulkPreviewJobListInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/bulk-preview-jobs`,
        queryParams: {
          status: toolInput.status?.join(","),
          kind: toolInput.kind,
          limit: toolInput.limit,
          cursor: toolInput.cursor,
        },
      };
    },
  },
  {
    name: "muggle-remote-bulk-preview-job-cancel",
    description: "Request cancellation of a bulk-preview job. Cancellation is cooperative — the harvester picks it up on its next tick and moves the job to status=cancelled.",
    inputSchema: schemas.BulkPreviewJobCancelInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.BulkPreviewJobCancelInputSchema>;
      return {
        method: "DELETE",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/bulk-preview-jobs/${toolInput.jobId}`,
      };
    },
  },
];

const testScriptTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-test-script-list",
    description:
      "List test scripts for a project, optionally filtered by test case and by environment lane. Returns up to 10 items per page by default (max 100). Response includes pagination metadata (totalCount, totalPages, hasMore) — check `hasMore` to decide whether to fetch additional pages.",
    inputSchema: schemas.TestScriptListInputSchema,
    dashboardLink: linkToInputProjectPage(DashboardPage.Scripts),
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestScriptListInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/test-scripts`,
        queryParams: {
          projectId: toolInput.projectId,
          testCaseId: toolInput.testCaseId,
          runEnvironmentType: toolInput.runEnvironmentType,
          page: toolInput.page,
          pageSize: toolInput.pageSize,
          sortBy: toolInput.sortBy,
          sortOrder: toolInput.sortOrder,
        },
      };
    },
  },
  {
    name: "muggle-remote-test-script-get",
    description: "Get details of a specific test script.",
    inputSchema: schemas.TestScriptGetInputSchema,
    entityReferenceFields: [TEST_SCRIPT_ID_REFERENCE_FIELD],
    dashboardLink: linkToFetchedTestScript,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TestScriptGetInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/test-scripts/${toolInput.testScriptId}`,
      };
    },
  },
  {
    name: "muggle-remote-test-script-delete",
    description: "Delete a test script by ID. This is a soft delete; the test case it belongs to is not affected.",
    inputSchema: schemas.TestScriptDeleteInputSchema,
    mapToUpstream: (input) => {
      const testScriptDeleteInput = input as z.infer<typeof schemas.TestScriptDeleteInputSchema>;
      return {
        method: "DELETE",
        path: `${MUGGLE_TEST_PREFIX}/test-scripts/${testScriptDeleteInput.testScriptId}`,
      };
    },
  },
];

const actionScriptTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-action-script-get",
    description: "Get the full action script content by ID. Use actionScriptId from a test script to fetch the complete script with all steps and element labels needed for replay.",
    inputSchema: schemas.ActionScriptGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ActionScriptGetInputSchema>;
      return {
        method: "GET",
        path: `/v1/protected/actionScript/${toolInput.actionScriptId}`,
      };
    },
  },
  {
    name: "muggle-remote-action-script-delete",
    description: "Permanently delete an action script by ID. Unlike the other delete tools this is a hard delete and cannot be undone, and any test script referencing it keeps an orphaned actionScriptId. Only the owner or a super user may call it.",
    inputSchema: schemas.ActionScriptDeleteInputSchema,
    mapToUpstream: (input) => {
      const actionScriptDeleteInput = input as z.infer<typeof schemas.ActionScriptDeleteInputSchema>;
      return {
        method: "DELETE",
        path: `/v1/protected/actionScript/${actionScriptDeleteInput.actionScriptId}`,
      };
    },
  },
];

const workflowTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-workflow-start-website-scan",
    description: "Scan a website to automatically discover testable user flows and UI interactions. Crawls the site and identifies use cases like signup, login, search, checkout, form submissions, and navigation patterns. Use this when setting up E2E acceptance testing for a site without predefined test cases.",
    inputSchema: schemas.WorkflowStartWebsiteScanInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowStartWebsiteScanInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/workflow/use-case/website-scan`,
        body: {
          projectId: toolInput.projectId,
          url: toolInput.url,
          description: toolInput.description,
          archiveUnapproved: toolInput.archiveUnapproved,
          ...(toolInput.workflowParams && { workflowParams: toolInput.workflowParams }),
        },
        timeoutMs: getWorkflowTimeoutMs(),
      };
    },
  },
  {
    name: "muggle-remote-workflow-list-website-scan-runtimes",
    description: "List website scan workflow runtimes.",
    inputSchema: schemas.WorkflowListRuntimesInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowListRuntimesInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/workflow/use-case/website-scan/workflowRuntimes`,
        queryParams: { projectId: toolInput.projectId },
      };
    },
  },
  {
    name: "muggle-remote-workflow-get-website-scan-latest-run",
    description: "Get the latest run status for a website scan workflow runtime.",
    inputSchema: schemas.WorkflowGetLatestRunInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowGetLatestRunInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/workflow/use-case/website-scan/${toolInput.workflowRuntimeId}/run/latest`,
      };
    },
  },
  {
    name: "muggle-remote-workflow-start-test-case-detection",
    description: "Start a test case detection workflow to generate test cases from use cases.",
    inputSchema: schemas.WorkflowStartTestCaseDetectionInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowStartTestCaseDetectionInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-case/test-case-detection`,
        body: {
          projectId: toolInput.projectId,
          useCaseId: toolInput.useCaseId,
          name: toolInput.name,
          description: toolInput.description,
          url: toolInput.url,
          ...(toolInput.workflowParams && { workflowParams: toolInput.workflowParams }),
        },
        timeoutMs: getWorkflowTimeoutMs(),
      };
    },
  },
  {
    name: "muggle-remote-wf-list-tc-detect-runtimes",
    description: "List test case detection workflow runtimes.",
    inputSchema: schemas.WorkflowListRuntimesInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowListRuntimesInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-case/test-case-detection/workflowRuntimes`,
        queryParams: { projectId: toolInput.projectId },
      };
    },
  },
  {
    name: "muggle-remote-wf-get-tc-detect-latest-run",
    description: "Get the latest run status for a test case detection workflow runtime.",
    inputSchema: schemas.WorkflowGetLatestRunInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowGetLatestRunInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-case/test-case-detection/${toolInput.workflowRuntimeId}/run/latest`,
      };
    },
  },
  {
    name: "muggle-remote-wf-get-tc-detect-batch-latest-run",
    description:
      "Get the latest run status for a test case detection batch workflow runtime, the one muggle-remote-use-case-candidates-approve returns as testCaseDetectionBatchWorkflowRuntimeId. Its result names the use cases that failed and whether the new test cases were connected to the test state graph.",
    inputSchema: schemas.WorkflowGetLatestRunInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowGetLatestRunInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-case/test-case-detection-batch/${toolInput.workflowRuntimeId}/run/latest`,
      };
    },
  },
  {
    name: "muggle-remote-workflow-start-test-script-generation",
    description: `Start a test script generation workflow. It records at one of the test case's runSettings records, whose resolutions muggle-remote-test-case-display-resolutions-update sets; pass runSettingsId to pick the record. ${TEST_CASE_LIMIT_GUIDANCE}`,
    inputSchema: schemas.WorkflowStartTestScriptGenerationInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    dashboardLink: linkToInputScriptDetails,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowStartTestScriptGenerationInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-script/test-script-generation`,
        body: {
          projectId: toolInput.projectId,
          testCaseId: toolInput.testCaseId,
          useCaseId: toolInput.useCaseId,
          name: toolInput.name,
          url: toolInput.url,
          goal: toolInput.goal,
          precondition: toolInput.precondition,
          instructions: toolInput.instructions,
          expectedResult: toolInput.expectedResult,
          ...(toolInput.runEnvironmentType && { runEnvironmentType: toolInput.runEnvironmentType }),
          ...(toolInput.runSettingsId && { runSettingsId: toolInput.runSettingsId }),
          ...(toolInput.workflowParams && { workflowParams: toolInput.workflowParams }),
        },
        timeoutMs: getWorkflowTimeoutMs(),
      };
    },
  },
  {
    name: "muggle-remote-workflow-start-test-script-generation-bulk",
    description: "Start a bulk test script generation workflow to generate scripts for multiple test cases in a single request.",
    inputSchema: schemas.WorkflowStartTestScriptGenerationBulkInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    dashboardLink: linkToInputProjectPage(DashboardPage.Scripts),
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowStartTestScriptGenerationBulkInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-script/test-script-generation/bulk`,
        body: {
          projectId: toolInput.projectId,
          name: toolInput.name,
          ...(toolInput.testCaseIds && { testCaseIds: toolInput.testCaseIds }),
          ...(toolInput.workflowParams && { workflowParams: toolInput.workflowParams }),
        },
        timeoutMs: getWorkflowTimeoutMs(),
      };
    },
  },
  {
    name: "muggle-remote-wf-get-ts-gen-latest-run",
    description:
      "Get the latest run status for a test script generation workflow runtime. The run's cost details, advanced feature invocations included, come from muggle-remote-report-cost-query with filterType 'workflowRun' and the run's ID.",
    inputSchema: schemas.WorkflowGetLatestRunInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowGetLatestRunInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-script/test-script-generation/${toolInput.workflowRuntimeId}/run/latest`,
      };
    },
  },
  {
    name: "muggle-remote-wf-get-latest-ts-gen-by-tc",
    description: "Get the latest test script generation runtime for a specific test case.",
    inputSchema: schemas.WorkflowGetLatestScriptGenByTestCaseInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowGetLatestScriptGenByTestCaseInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-script/test-script-generation/testcases/${toolInput.testCaseId}/runtime/latest`,
      };
    },
  },
  {
    name: "muggle-remote-workflow-start-test-script-replay",
    description: "Start a test script replay workflow to execute a single test script.",
    inputSchema: schemas.WorkflowStartTestScriptReplayInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    entityReferenceFields: [USE_CASE_ID_REFERENCE_FIELD, TEST_CASE_ID_REFERENCE_FIELD, TEST_SCRIPT_ID_REFERENCE_FIELD],
    dashboardLink: linkToInputScriptDetails,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowStartTestScriptReplayInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-script/test-script-replay`,
        body: {
          projectId: toolInput.projectId,
          useCaseId: toolInput.useCaseId,
          testCaseId: toolInput.testCaseId,
          testScriptId: toolInput.testScriptId,
          name: toolInput.name,
          ...(toolInput.workflowParams && { workflowParams: toolInput.workflowParams }),
        },
        timeoutMs: getWorkflowTimeoutMs(),
      };
    },
  },
  {
    name: "muggle-remote-wf-get-ts-replay-latest-run",
    description:
      "Get the latest run status for a test script replay workflow runtime. A replay short ID such as R-2051 resolves to that replay's workflow runtime, and the tool returns that runtime's latest run. " +
      "The run's cost details, advanced feature invocations included, come from muggle-remote-report-cost-query with filterType 'workflowRun' and the run's ID.",
    inputSchema: schemas.WorkflowGetReplayLatestRunInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    entityReferenceFields: [REPLAY_WORKFLOW_RUNTIME_ID_REFERENCE_FIELD],
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowGetReplayLatestRunInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-script/test-script-replay/${toolInput.workflowRuntimeId}/run/latest`,
      };
    },
  },
  {
    name: "muggle-remote-workflow-start-test-script-replay-bulk",
    description: "Start a bulk test script replay workflow to execute multiple test scripts.",
    inputSchema: schemas.WorkflowStartTestScriptReplayBulkInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    dashboardLink: linkToInputProjectPage(DashboardPage.Runs),
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowStartTestScriptReplayBulkInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-script/test-script-replay/bulk/workflowRuntimes`,
        body: {
          projectId: toolInput.projectId,
          name: toolInput.name,
          intervalSec: toolInput.intervalSec,
          useCaseId: toolInput.useCaseId,
          namePrefix: toolInput.namePrefix,
          limit: toolInput.limit,
          testCaseIds: toolInput.testCaseIds,
          repeatPerTestCase: toolInput.repeatPerTestCase,
          ...(toolInput.fanOutChoice && { fanOutChoice: toolInput.fanOutChoice }),
          ...(toolInput.workflowParams && { workflowParams: toolInput.workflowParams }),
        },
        timeoutMs: getWorkflowTimeoutMs(),
      };
    },
  },
  {
    name: "muggle-remote-wf-list-ts-replay-bulk-runtimes",
    description: "List bulk test script replay workflow runtimes.",
    inputSchema: schemas.WorkflowListRuntimesInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowListRuntimesInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-script/test-script-replay/bulk/workflowRuntimes`,
        queryParams: { projectId: toolInput.projectId },
      };
    },
  },
  {
    name: "muggle-remote-wf-get-ts-replay-bulk-latest-run",
    description: "Get the latest run status for a bulk test script replay workflow runtime.",
    inputSchema: schemas.WorkflowGetLatestRunInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowGetLatestRunInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-script/test-script-replay/bulk/${toolInput.workflowRuntimeId}/run/latest`,
      };
    },
  },
  {
    name: "muggle-remote-wf-get-replay-bulk-batch-summary",
    description: "Get the summary of a bulk replay run batch.",
    inputSchema: schemas.WorkflowGetReplayBulkBatchSummaryInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowGetReplayBulkBatchSummaryInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/workflow/test-script/test-script-replay/bulk/run-batch/${toolInput.runBatchId}/summary`,
      };
    },
  },
  {
    name: "muggle-remote-workflow-cancel-run",
    description: "Cancel a running workflow run.",
    inputSchema: schemas.WorkflowCancelRunInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowCancelRunInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/workflow/runs/${toolInput.workflowRunId}/cancel`,
      };
    },
  },
  {
    name: "muggle-remote-workflow-cancel-runtime",
    description: "Cancel a workflow runtime and all its runs.",
    inputSchema: schemas.WorkflowCancelRuntimeInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WorkflowCancelRuntimeInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/workflow/runtimes/${toolInput.workflowRuntimeId}/cancel`,
      };
    },
  },
  {
    name: "muggle-remote-local-run-upload",
    description: "Upload a locally executed run (generation/replay) to cloud workflow records.",
    inputSchema: schemas.LocalRunUploadInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.LocalRunUploadInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/local-run/upload`,
        body: {
          projectId: toolInput.projectId,
          useCaseId: toolInput.useCaseId,
          testCaseId: toolInput.testCaseId,
          runType: toolInput.runType,
          ...(toolInput.runEnvironmentType && { runEnvironmentType: toolInput.runEnvironmentType }),
          productionUrl: toolInput.productionUrl,
          localExecutionContext: {
            originalUrl: toolInput.localExecutionContext.originalUrl,
            productionUrl: toolInput.localExecutionContext.productionUrl,
            runByUserId: toolInput.localExecutionContext.runByUserId,
            machineHostname: toolInput.localExecutionContext.machineHostname,
            osInfo: toolInput.localExecutionContext.osInfo,
            electronAppVersion: toolInput.localExecutionContext.electronAppVersion,
            mcpServerVersion: toolInput.localExecutionContext.mcpServerVersion,
            localExecutionCompletedAt: toolInput.localExecutionContext.localExecutionCompletedAt,
            uploadedAt: toolInput.localExecutionContext.uploadedAt,
          },
          actionScript: toolInput.actionScript,
          status: toolInput.status,
          executionTimeMs: toolInput.executionTimeMs,
          errorMessage: toolInput.errorMessage,
          ...(toolInput.summaryStep && { summaryStep: toolInput.summaryStep }),
          ...(toolInput.failedStepIndex !== undefined && { failedStepIndex: toolInput.failedStepIndex }),
          ...(toolInput.terminalOutcome && { terminalOutcome: toolInput.terminalOutcome }),
          ...(toolInput.pinnedAccount && { pinnedAccount: toolInput.pinnedAccount }),
          ...(toolInput.freshSession === true && { freshSession: true }),
          ...(toolInput.runSettingsId && { runSettingsId: toolInput.runSettingsId }),
          ...(toolInput.displayParams && { displayParams: toolInput.displayParams }),
        },
      };
    },
  },
];

const reportTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-project-test-results-summary-get",
    description: "Get a summary of test results for a project.",
    inputSchema: schemas.ProjectTestResultsSummaryInputSchema,
    dashboardLink: linkToInputProjectPage(DashboardPage.Runs),
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectTestResultsSummaryInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/testResults`,
      };
    },
  },
  {
    name: "muggle-remote-project-test-scripts-summary-get",
    description:
      "Get a paginated, slimmed script-generation summary for a project. One row per TEST CASE, not per script: a test case with no script yet still gets a row, with `testScriptId` absent and a status such as TEST_CASE_DRAFTED. Row count is therefore a test-case count — do not read it as a number of scripts, and do not infer from a row's presence that a script exists. Response shape: { page, pageSize, totalCount, totalPages, hasMore, scripts: [{ status, testCaseId, testCaseTitle, useCaseId, useCaseTitle, testScriptId, lastRunAt, error }] }. Returns 20 rows per page by default (max 100). Check `hasMore` to decide whether to fetch additional pages. Use muggle-remote-test-script-get for full per-script detail.",
    inputSchema: schemas.ProjectTestScriptsSummaryInputSchema,
    dashboardLink: linkToInputProjectPage(DashboardPage.Scripts),
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectTestScriptsSummaryInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/test-scripts/summary`,
        queryParams: {
          page: toolInput.page,
          pageSize: toolInput.pageSize,
          sortBy: toolInput.sortBy,
          sortOrder: toolInput.sortOrder,
        },
      };
    },
    mapFromUpstream: mapTestScriptsSummary,
  },
  {
    name: "muggle-remote-project-test-runs-summary-get",
    description:
      "Get a paginated, slimmed summary of latest test runs for a project. Response shape: { page, pageSize, totalCount, totalPages, hasMore, runs: [{ status, testCaseId, testCaseTitle, useCaseId, useCaseTitle, lastRunAt, error, latestWorkflowRunId }] }. Returns 20 runs per page by default (max 100). `totalCount` is the project-wide total after the replay-status filter; `runs` is the page slice. Check `hasMore` to decide whether to fetch additional pages. Use muggle-remote-test-case-get for per-case detail. `latestWorkflowRunId` is a run id, not a workflow runtime id, so the *-latest-run tools will not find it.",
    inputSchema: schemas.ProjectTestRunsSummaryInputSchema,
    dashboardLink: linkToInputProjectPage(DashboardPage.Runs),
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectTestRunsSummaryInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/test-runs/summary/paginated`,
        queryParams: {
          page: toolInput.page,
          pageSize: toolInput.pageSize,
          sortBy: toolInput.sortBy,
          sortOrder: toolInput.sortOrder,
        },
      };
    },
    mapFromUpstream: mapTestRunsSummary,
  },
  {
    name: "muggle-remote-report-stats-summary-get",
    description:
      "Get report statistics summary for a project: key metrics, completeness, complexity, and costAnalysis — all-time token spend in USD with a breakdown by testing stage, by model (input/output/cache tokens), and by highest-cost test case. costAnalysis is absent when the project has no token spend.",
    inputSchema: schemas.ReportStatsSummaryInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ReportStatsSummaryInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/report/stats-summary`,
        queryParams: { projectId: toolInput.projectId },
      };
    },
  },
  {
    name: "muggle-remote-report-cost-query",
    description:
      "Query token cost for entities of a project, optionally over a UTC date range. Returns totalsById (tokens and USD per filter ID) and breakdownById (per filter ID: spend by testing stage, by model with input/output/cache tokens, by test case, and byAdvancedFeature: each advanced feature's billingLine, invocationCount, tokensPerInvocation and totalTokens). " +
      "For one run's cost details, pass filterType 'workflowRun' and the run's workflow run ID.",
    inputSchema: schemas.ReportCostQueryInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ReportCostQueryInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/report/cost/query`,
        body: {
          projectId: toolInput.projectId,
          startDateKey: toolInput.startDateKey,
          endDateKey: toolInput.endDateKey,
          filterType: toolInput.filterType,
          filterIds: toolInput.filterIds,
        },
      };
    },
  },
  {
    name: "muggle-remote-report-preferences-upsert",
    description: "Update report delivery preferences for a project.",
    inputSchema: schemas.ReportPreferencesUpsertInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ReportPreferencesUpsertInputSchema>;
      return {
        method: "PUT",
        path: `${MUGGLE_TEST_PREFIX}/report/preferences`,
        body: {
          projectId: toolInput.projectId,
          channels: toolInput.channels,
          emails: toolInput.emails,
          phones: toolInput.phones,
          webhookUrl: toolInput.webhookUrl,
          defaultExportFormat: toolInput.defaultExportFormat,
        },
      };
    },
  },
  {
    name: "muggle-remote-report-final-generate",
    description: `Generate a final test report for a project and render it as a file in exportFormat and language (default en). Returns { workflowRuntimeId, exportId } before the file exists: poll ${REPORT_EXPORT_GET_TOOL_NAME} with exportId until state is READY to get a short-lived downloadUrl. To export a report that already exists, use ${REPORT_EXPORT_CREATE_TOOL_NAME}.`,
    inputSchema: schemas.ReportFinalGenerateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ReportFinalGenerateInputSchema>;
      const body: Record<string, unknown> = {
        projectId: toolInput.projectId,
        exportFormat: toolInput.exportFormat,
      };
      if (toolInput.language !== undefined) body.language = toolInput.language;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/report/final/generate`,
        body: body,
        timeoutMs: getWorkflowTimeoutMs(),
      };
    },
  },
  {
    name: REPORT_EXPORT_CREATE_TOOL_NAME,
    description: `Export an existing final report as a file in exportFormat and language (default en) without regenerating it: no AI cost and no report email. Returns the export ${REPORT_EXPORT_VIEW_SHAPE}: state READY with a downloadUrl valid about 15 minutes, or FAILED with failureReason.`,
    inputSchema: schemas.ReportExportCreateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ReportExportCreateInputSchema>;
      const body: Record<string, unknown> = {
        reportId: toolInput.reportId,
        exportFormat: toolInput.exportFormat,
      };
      if (toolInput.language !== undefined) body.language = toolInput.language;
      return {
        method: "POST",
        path: REPORT_EXPORTS_PATH,
        body: body,
      };
    },
  },
  {
    name: REPORT_EXPORT_GET_TOOL_NAME,
    description: `Get a report export. Returns ${REPORT_EXPORT_VIEW_SHAPE}. state is PENDING (the report is still generating; poll again), READY (each read carries a fresh downloadUrl valid about 15 minutes), FAILED (see failureReason) or EXPIRED (the file was deleted; export it again with ${REPORT_EXPORT_CREATE_TOOL_NAME}).`,
    inputSchema: schemas.ReportExportGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ReportExportGetInputSchema>;
      return {
        method: "GET",
        path: `${REPORT_EXPORTS_PATH}/${encodeURIComponent(toolInput.exportId)}`,
      };
    },
  },
];

const secretTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-secret-list",
    description:
      "List all secrets for a project: each secret's id, name, description, source and timestamps. Secret values are never returned.",
    inputSchema: schemas.SecretListInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.SecretListInputSchema>;
      return buildSecretListCall(toolInput.projectId);
    },
    mapFromUpstream: mapSecretList,
  },
  {
    name: "muggle-remote-secret-create",
    description:
      "Create a new secret (credential) for a project. Returns the created secret's metadata; the value is never echoed back.",
    inputSchema: schemas.SecretCreateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.SecretCreateInputSchema>;
      return buildSecretCreateCall(toolInput);
    },
    mapFromUpstream: mapSecret,
  },
  {
    name: "muggle-remote-secret-get",
    description: "Get a specific secret's metadata: id, name, description, source and timestamps. The secret value is never returned.",
    inputSchema: schemas.SecretGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.SecretGetInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/secrets/${toolInput.secretId}`,
      };
    },
    mapFromUpstream: mapSecret,
  },
  {
    name: "muggle-remote-secret-update",
    description: "Update an existing secret. Returns the updated secret's metadata; the value is never echoed back.",
    inputSchema: schemas.SecretUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.SecretUpdateInputSchema>;
      return buildSecretUpdateCall(toolInput);
    },
    mapFromUpstream: mapSecret,
  },
  {
    name: "muggle-remote-secret-delete",
    description: "Delete a secret from a project. Returns the deleted secret's metadata; the value is never returned.",
    inputSchema: schemas.SecretDeleteInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.SecretDeleteInputSchema>;
      return {
        method: "DELETE",
        path: `${MUGGLE_TEST_PREFIX}/secrets/${toolInput.secretId}`,
      };
    },
    mapFromUpstream: mapSecret,
  },
  {
    name: "muggle-remote-secret-type-list",
    description:
      "List the types a secret group can have, each with its fields in order: field key, label (which carries the expected format, e.g. 'Expiry (MM/YY)'), whether it is required, and whether it is masked. Call before muggle-remote-secret-group-create or muggle-remote-secret-group-update. Response shape: [{ secretType, label, fields: [{ field, label, isRequired, isMasked }] }].",
    inputSchema: schemas.EmptyInputSchema,
    mapToUpstream: () => {
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/secret-types`,
      };
    },
  },
  {
    name: "muggle-remote-secret-group-list",
    description:
      "List a project's typed secret groups, each with its member secrets in field order, plus the project's ungrouped user-provided secrets. Secret values are never returned. Response shape: { groups: [{ group, members: [{ field, secret }] }], adhocSecrets: [secret] }.",
    inputSchema: schemas.SecretGroupListInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.SecretGroupListInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/secret-groups`,
        queryParams: { projectId: toolInput.projectId },
      };
    },
    mapFromUpstream: mapSecretGroupListing,
  },
  {
    name: "muggle-remote-secret-group-create",
    description:
      "Create a typed secret group for a project: one named credential, such as a login or a payment card, whose fields are stored as member secrets and offered to test runs together. Pass `fields` as a map of field name to value; call muggle-remote-secret-type-list first for each secretType's fields, which are required, and their formats. Member secret names are the groupName slug plus the field ('Visa test' gives visa_test_card_number); a name that collides with an existing secret or group is rejected. Secret values are never returned.",
    inputSchema: schemas.SecretGroupCreateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.SecretGroupCreateInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/secret-groups`,
        body: {
          projectId: toolInput.projectId,
          secretType: toolInput.secretType,
          groupName: toolInput.groupName,
          description: toolInput.description,
          fields: toolInput.fields,
        },
      };
    },
    mapFromUpstream: mapSecretGroupSummary,
  },
  {
    name: "muggle-remote-secret-group-update",
    description:
      "Update a secret group's description or field values; its secretType and groupName are fixed. In `fields`, a non-empty value sets the field (adding a missing optional one), an empty string clears an optional field (a required field cannot be cleared), and an omitted field stays unchanged. Call muggle-remote-secret-type-list for each secretType's fields, which are required, and their formats. Secret values are never returned.",
    inputSchema: schemas.SecretGroupUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.SecretGroupUpdateInputSchema>;
      const body: Record<string, unknown> = {};
      if (toolInput.description !== undefined) body.description = toolInput.description;
      if (toolInput.fields !== undefined) body.fields = toolInput.fields;
      return {
        method: "PUT",
        path: `${MUGGLE_TEST_PREFIX}/secret-groups/${toolInput.groupId}`,
        body: body,
      };
    },
    mapFromUpstream: mapSecretGroupSummary,
  },
  {
    name: "muggle-remote-secret-group-delete",
    description:
      "Delete a secret group together with its member secrets. This is a soft delete. Secret values are never returned.",
    inputSchema: schemas.SecretGroupDeleteInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.SecretGroupDeleteInputSchema>;
      return {
        method: "DELETE",
        path: `${MUGGLE_TEST_PREFIX}/secret-groups/${toolInput.groupId}`,
      };
    },
    mapFromUpstream: mapSecretGroupSummary,
  },
];

const prdFileTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-prd-file-upload",
    description:
      "Upload a PRD file to a project, from a path on this machine (filePath, read from disk) or as base64 content. PRD processing reads the file as text, so a filePath must be Markdown, plain text or HTML. Returns prdFilePath, contentChecksum (the file's SHA-256) and fileSize, which muggle-remote-workflow-start-prd-file-process takes.",
    inputSchema: schemas.PrdFileUploadInputSchema,
    mapToUpstream: (input) => buildPrdFileUploadCall(input as schemas.PrdFileUploadInput),
  },
  {
    name: "muggle-remote-prd-file-list-by-project",
    description: "List all PRD files associated with a project.",
    inputSchema: schemas.PrdFileListInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.PrdFileListInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/prd-files`,
      };
    },
  },
  {
    name: "muggle-remote-prd-file-delete",
    description: "Delete a PRD file from a project.",
    inputSchema: schemas.PrdFileDeleteInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.PrdFileDeleteInputSchema>;
      return {
        method: "DELETE",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/prd-files/${toolInput.prdFileId}`,
      };
    },
  },
  {
    name: "muggle-remote-workflow-start-prd-file-process",
    description:
      "Start a PRD file processing workflow. It proposes use cases as candidates in the project's discovery memory, each with useCase.sourceMetadata.prdFileId set to the returned prdFile.id; it creates no use case. Approve the chosen candidates with muggle-remote-use-case-candidates-approve.",
    inputSchema: schemas.PrdFileProcessStartInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.PrdFileProcessStartInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/workflow/use-case/prd-file-process`,
        body: {
          projectId: toolInput.projectId,
          name: toolInput.name,
          description: toolInput.description,
          prdFilePath: toolInput.prdFilePath,
          originalFileName: toolInput.originalFileName,
          url: toolInput.url,
          contentChecksum: toolInput.contentChecksum,
          fileSize: toolInput.fileSize,
        },
      };
    },
  },
  {
    name: "muggle-remote-wf-get-prd-process-latest-run",
    description: "Get the latest run status of a PRD file processing workflow.",
    inputSchema: schemas.PrdFileProcessLatestRunInputSchema,
    mapFromUpstream: mapRunResponseWithFailureGuidance,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.PrdFileProcessLatestRunInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/workflow/use-case/prd-file-process/${toolInput.workflowRuntimeId}/run/latest`,
      };
    },
  },
];

const pricingTools: IQaToolDefinition[] = [
  {
    name: PRICING_GET_TOOL_NAME,
    description:
      "Get Muggle AI's current pricing: plans (monthly price, per-seat terms, concurrent workflows, included tokens, features), " +
      "the token price per million, the token packages for sale, and the one token price of each advanced feature invocation " +
      "(a CAPTCHA solve, a test inbox read, an SMS read), charged whatever the model source. Read live from the backend; no sign-in needed. " +
      "Response shape: { catalogVersion, plans: [{ planId, name, monthlyPriceUsd, isPerSeat, minimumSeats, concurrentWorkflows, includedTokens, tokenGrantCadence, featureDescriptions }], tokenPackages: [{ packageId, name, tokens, priceUsd }], tokenPriceUsdPerMillion, advancedFeaturePricing: { tokensPerInvocation, features: [{ featureId, name, billingLine, invocationDescription }] } }.",
    inputSchema: schemas.EmptyInputSchema,
    requiresAuth: false,
    mapToUpstream: () => ({ method: "GET", path: PRODUCT_CATALOG_PATH }),
    mapFromUpstream: mapPricingCatalog,
  },
];

const walletTools: IQaToolDefinition[] = [
  {
    name: WALLET_PACKAGE_LIST_TOOL_NAME,
    description:
      "List the token packages the signed-in user can buy, with the packageId muggle-remote-wallet-topup and " +
      "muggle-remote-wallet-auto-topup-update take. Response shape: { packages: [{ packageId, name, description, tokens, price, currency }], tokenPriceUsdPerMillion }.",
    inputSchema: schemas.EmptyInputSchema,
    dashboardLink: linkToBilling,
    mapToUpstream: () => ({ method: "GET", path: WALLET_PACKAGES_PATH }),
    mapFromUpstream: mapWalletPackageList,
  },
  {
    name: WALLET_TOPUP_TOOL_NAME,
    description:
      "Create a Stripe checkout session to purchase a token package. Get packageId from muggle-remote-wallet-package-list.",
    inputSchema: schemas.WalletTopUpInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WalletTopUpInputSchema>;
      return {
        method: "POST",
        path: "/v1/protected/wallet/topup",
        body: {
          packageId: toolInput.packageId,
          checkoutSuccessCallback: toolInput.checkoutSuccessCallback,
          checkoutCancelCallback: toolInput.checkoutCancelCallback,
        },
      };
    },
  },
  {
    name: "muggle-remote-wallet-pm-create-setup-session",
    description: "Create a Stripe setup session to add a payment method.",
    inputSchema: schemas.WalletPaymentMethodCreateSetupSessionInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WalletPaymentMethodCreateSetupSessionInputSchema>;
      return {
        method: "POST",
        path: "/v1/protected/wallet/payment-methods/setup",
        body: {
          checkoutSuccessCallback: toolInput.checkoutSuccessCallback,
          checkoutCancelCallback: toolInput.checkoutCancelCallback,
        },
      };
    },
  },
  {
    name: "muggle-remote-wallet-auto-topup-set-payment-method",
    description: "Set the saved payment method used by wallet auto top-up.",
    inputSchema: schemas.WalletAutoTopUpSetPaymentMethodInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WalletAutoTopUpSetPaymentMethodInputSchema>;
      return {
        method: "PUT",
        path: "/v1/protected/wallet/auto-topup/payment-method",
        body: { paymentMethodId: toolInput.paymentMethodId },
      };
    },
  },
  {
    name: "muggle-remote-wallet-payment-method-list",
    description: "List saved payment methods.",
    inputSchema: schemas.WalletPaymentMethodListInputSchema,
    dashboardLink: linkToBilling,
    mapToUpstream: () => {
      return {
        method: "GET",
        path: "/v1/protected/wallet/payment-methods",
      };
    },
  },
  {
    name: "muggle-remote-wallet-auto-topup-update",
    description: "Update wallet auto-topup settings.",
    inputSchema: schemas.WalletAutoTopUpUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.WalletAutoTopUpUpdateInputSchema>;
      return {
        method: "PUT",
        path: WALLET_AUTO_TOP_UP_PATH,
        body: {
          enabled: toolInput.enabled,
          topUpTriggerTokenThreshold: toolInput.topUpTriggerTokenThreshold,
          packageId: toolInput.packageId,
        },
      };
    },
  },
  {
    name: "muggle-remote-wallet-low-balance-alert-get",
    description:
      "Get the low-balance alert threshold, in US dollars, of the signed-in user's personal wallet. The alert opens when the balance drops below the threshold and notifies the wallet owner. " +
      "Response shape: { isEnabled, thresholdUsd, thresholdTokens, isDefault, defaultThresholdUsd }, thresholdUsd being the threshold in force. " +
      "Change it with muggle-remote-wallet-low-balance-alert-update. For an organization's threshold, call muggle-remote-organization-wallet-settings-get.",
    inputSchema: schemas.WalletLowBalanceAlertGetInputSchema,
    mapToUpstream: () => ({ method: "GET", path: PERSONAL_LOW_BALANCE_ALERT_PATH }),
  },
  {
    name: "muggle-remote-wallet-low-balance-alert-update",
    description:
      "Set the low-balance alert threshold, in US dollars, of the signed-in user's personal wallet, or of an organization's wallet when organizationId is given. " +
      "thresholdUsd null resets it to the default. Personal: isEnabled switches the alert on or off, and an omitted field keeps its saved value. " +
      "Organization: only its Owners may change the threshold, which is also its auto top-up level; its alert cannot be switched off, so isEnabled is refused. " +
      "Separate from the personal auto top-up trigger (muggle-remote-wallet-auto-topup-update). A balance already below the new threshold alerts at once; one at or above it clears an open alert. " +
      "Response shape, after the save: personal as muggle-remote-wallet-low-balance-alert-get (thresholdUsd is the threshold now in force), organization as muggle-remote-organization-wallet-settings-get (resolvedLevelUsd is).",
    inputSchema: schemas.WalletLowBalanceAlertUpdateInputSchema,
    mapToUpstream: () => {
      throw new Error("LOCAL_HANDLER_ONLY");
    },
    localHandler: async (input, correlationId) => {
      const toolInput = input as z.infer<typeof schemas.WalletLowBalanceAlertUpdateInputSchema>;
      return updateLowBalanceAlertAsync({ alertUpdate: toolInput, correlationId: correlationId });
    },
  },
  {
    name: WALLET_BALANCE_GET_TOOL_NAME,
    description:
      "Read the signed-in user's personal wallet token balance; the account comes from the credential in effect, so no user id is passed. " +
      "Response shape: { balance, dashboardUrl }; dashboardUrl is the personal billing page, the URL to pass as checkoutSuccessCallback and checkoutCancelCallback.",
    inputSchema: schemas.EmptyInputSchema,
    mapToUpstream: () => {
      throw new Error("LOCAL_HANDLER_ONLY");
    },
    localHandler: async (_input, correlationId) => readPersonalWalletBalanceAsync(correlationId),
  },
  {
    name: WALLET_AUTO_TOP_UP_GET_TOOL_NAME,
    description:
      "Read the personal wallet's auto top-up settings: whether it is on, the balance it fires below, the token package it buys and the saved card it charges. " +
      "Response shape: { settings: { enabled, topUpTriggerTokenThreshold, packageId, paymentMethodId, lastTriggeredAt } }; packageId is empty and paymentMethodId absent until auto top-up is set up. " +
      "Name the card by matching paymentMethodId in muggle-remote-wallet-payment-method-list.",
    inputSchema: schemas.EmptyInputSchema,
    mapToUpstream: () => ({ method: "GET", path: WALLET_AUTO_TOP_UP_PATH }),
  },
  {
    name: ORGANIZATION_WALLET_BALANCE_GET_TOOL_NAME,
    description:
      "Read an organization wallet's token balance; any active member may. " +
      "Response shape: { tokenBalance, dashboardUrl }; dashboardUrl is the organization's billing page, the URL to pass as checkoutSuccessCallback and checkoutCancelCallback.",
    inputSchema: schemas.OrganizationWalletTargetInputSchema,
    dashboardLink: linkToInputOrganizationBilling,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.OrganizationWalletTargetInputSchema>;
      return {
        method: "GET",
        path: buildOrganizationWalletBalancePath(toolInput.organizationId),
      };
    },
  },
  {
    name: ORGANIZATION_WALLET_SETTINGS_GET_TOOL_NAME,
    description:
      "Read an organization wallet's low-balance and auto top-up settings; any active member may. Owners and Admins are alerted when the balance falls below resolvedLevelUsd (resolvedLevelTokens in tokens), and auto top-up then charges savedCard amountUsd; change that level with muggle-remote-wallet-low-balance-alert-update. " +
      "Response shape: { lowBalanceLevelMode, fixedLevelUsd, resolvedLevelUsd, fixedLevelTokens, resolvedLevelTokens, isLowBalanceEmailEnabled, autoTopUp: { isEnabled, amountUsd, savedCard: { brand, last4 } | null }, purchase: { tokensPerUsd, minAmountUsd, maxAmountUsd } }.",
    inputSchema: schemas.OrganizationWalletTargetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.OrganizationWalletTargetInputSchema>;
      return {
        method: "GET",
        path: buildOrganizationWalletSettingsPath(toolInput.organizationId),
      };
    },
  },
  {
    name: ORGANIZATION_WALLET_TOP_UP_TOOL_NAME,
    description:
      "Create a Stripe checkout session for an organization token purchase of a whole-dollar amount; Owners and Admins only. " +
      "Before calling, restate the organization, the amount and the tokens (amountUsd × purchase.tokensPerUsd), and have the user confirm. " +
      "A purchase made while no auto top-up amount is set saves the card and turns auto top-up on at that amount. Response shape: { sessionId, checkoutUrl }.",
    inputSchema: schemas.OrganizationWalletTopUpInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.OrganizationWalletTopUpInputSchema>;
      return {
        method: "POST",
        path: buildOrganizationWalletTopUpPath(toolInput.organizationId),
        body: {
          amountUsd: toolInput.amountUsd,
          successUrl: toolInput.checkoutSuccessCallback,
          cancelUrl: toolInput.checkoutCancelCallback,
        },
      };
    },
  },
  {
    name: ORGANIZATION_WALLET_SETTINGS_UPDATE_TOOL_NAME,
    description:
      "Turn an organization wallet's auto top-up on or off, or change its amount; Owner only. The backend replaces the whole settings, so pass lowBalanceLevelMode, fixedLevelTokens and isLowBalanceEmailEnabled as muggle-remote-organization-wallet-settings-get returns them; " +
      "the low-balance level auto top-up fires below is changed with muggle-remote-wallet-low-balance-alert-update. " +
      "Turning auto top-up on, or changing its amount, authorizes future charges: restate the card, the amount, the tokens, the level and that it repeats until turned off, and have the user confirm first. " +
      "Turning it on needs a card saved by an earlier card purchase. Response shape: the settings, as muggle-remote-organization-wallet-settings-get returns them.",
    inputSchema: schemas.OrganizationWalletSettingsUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.OrganizationWalletSettingsUpdateInputSchema>;
      const settingsUpdateBody: IOrganizationWalletSettingsUpdateBody = {
        lowBalanceLevelMode: toolInput.lowBalanceLevelMode,
        ...(toolInput.fixedLevelTokens !== undefined && { fixedLevelTokens: toolInput.fixedLevelTokens }),
        isLowBalanceEmailEnabled: toolInput.isLowBalanceEmailEnabled,
        autoTopUp: {
          isEnabled: toolInput.autoTopUp.isEnabled,
          ...(toolInput.autoTopUp.amountUsd !== undefined && { amountUsd: toolInput.autoTopUp.amountUsd }),
        },
      };
      return {
        method: "PATCH",
        path: buildOrganizationWalletSettingsPath(toolInput.organizationId),
        body: settingsUpdateBody,
      };
    },
  },
];

const recommendationTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-recommend-schedule",
    description: "Get recommendations for test scheduling based on project needs.",
    inputSchema: schemas.RecommendScheduleInputSchema,
    requiresAuth: false,
    mapToUpstream: () => {
      throw new Error("RECOMMENDATION_ONLY");
    },
    mapFromUpstream: () => {
      return {
        recommendations: [
          {
            title: "Nightly Regression Tests",
            rationale: "Running tests every night catches regressions quickly.",
            schedule: "0 2 * * *",
            timezone: "UTC",
          },
          {
            title: "On-Demand with Smoke Tests",
            rationale: "Run smoke tests on every PR, full regression on merge.",
            schedule: "Pull Request trigger + main branch merge",
          },
          {
            title: "Continuous Monitoring",
            rationale: "Run tests every 4 hours for production monitoring.",
            schedule: "0 */4 * * *",
          },
        ],
      };
    },
    localHandler: async () => {
      return {
        recommendations: [
          {
            title: "Nightly Regression Tests",
            rationale: "Running tests every night catches regressions quickly.",
            schedule: "0 2 * * *",
            timezone: "UTC",
          },
          {
            title: "On-Demand with Smoke Tests",
            rationale: "Run smoke tests on every PR, full regression on merge.",
            schedule: "Pull Request trigger + main branch merge",
          },
          {
            title: "Continuous Monitoring",
            rationale: "Run tests every 4 hours for production monitoring.",
            schedule: "0 */4 * * *",
          },
        ],
      };
    },
  },
  {
    name: "muggle-remote-recommend-cicd-setup",
    description: "Get recommendations and templates for CI/CD integration.",
    inputSchema: schemas.RecommendCicdSetupInputSchema,
    requiresAuth: false,
    mapToUpstream: () => {
      throw new Error("RECOMMENDATION_ONLY");
    },
    localHandler: async (input) => {
      const toolInput = input as z.infer<typeof schemas.RecommendCicdSetupInputSchema>;
      const provider = toolInput?.repositoryProvider || "github";

      const recommendations = [];

      if (provider === "github" || provider === "other") {
        recommendations.push({
          title: "GitHub Actions Integration",
          rationale: "Native GitHub integration with minimal setup.",
          steps: [
            "Create .github/workflows/muggle-test.yml",
            "Add MUGGLE_AI_API_KEY as a repository secret",
            "Configure workflow trigger",
          ],
        });
      }

      if (provider === "azureDevOps" || provider === "other") {
        recommendations.push({
          title: "Azure DevOps Pipelines Integration",
          rationale: "Native Azure DevOps integration with pipeline triggers.",
          steps: [
            "Create azure-pipelines.yml",
            "Add MUGGLE_AI_API_KEY to variable group",
            "Configure triggers",
          ],
        });
      }

      if (provider === "gitlab" || provider === "other") {
        recommendations.push({
          title: "GitLab CI Integration",
          rationale: "Native GitLab CI integration with merge request pipelines.",
          steps: [
            "Add .gitlab-ci.yml",
            "Add MUGGLE_AI_API_KEY as CI/CD variable",
            "Configure pipeline rules",
          ],
        });
      }

      return { recommendations: recommendations };
    },
  },
];

/** API key endpoint prefix. */
const API_KEY_PREFIX = "/v1/protected/api-keys";

const apiKeyTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-auth-api-key-create",
    description: "Create a new API key for the authenticated user. Requires existing authentication.",
    inputSchema: schemas.ApiKeyCreateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ApiKeyCreateInputSchema>;
      return {
        method: "POST",
        path: API_KEY_PREFIX,
        body: {
          name: toolInput.name || "MCP Gateway Key",
          expiry: toolInput.expiry || "90d",
        },
      };
    },
    mapFromUpstream: (response) => {
      const toolInput = response.data as {
        id: string;
        key: string;
        name: string | null;
        status: string;
        prefix: string;
        lastFour: string;
        createdAt: number;
        expiresAt: number | null;
      };

      const maskedKey = `${toolInput.prefix}...${toolInput.lastFour}`;
      const expiresAt = toolInput.expiresAt
        ? new Date(toolInput.expiresAt).toISOString()
        : "never";

      return {
        success: true,
        message: "API key created.",
        apiKey: {
          id: toolInput.id,
          key: toolInput.key,
          hint: maskedKey,
          name: toolInput.name,
          status: toolInput.status,
          createdAt: new Date(toolInput.createdAt).toISOString(),
          expiresAt: expiresAt,
        },
        note: "The full API key is returned only once. Store it securely.",
      };
    },
  },
  {
    name: "muggle-remote-auth-api-key-list",
    description: "List all API keys for the authenticated user. Shows key metadata but not the secret values.",
    inputSchema: schemas.ApiKeyListInputSchema,
    mapToUpstream: () => {
      return {
        method: "GET",
        path: API_KEY_PREFIX,
      };
    },
    mapFromUpstream: (response) => {
      const keys = response.data as Array<{
        id: string;
        name: string | null;
        status: string;
        prefix: string;
        lastFour: string;
        createdAt: number;
        expiresAt: number | null;
        revokedAt: number | null;
      }>;

      return {
        success: true,
        count: keys.length,
        apiKeys: keys.map((key) => ({
          id: key.id,
          name: key.name,
          status: key.status,
          hint: `${key.prefix}...${key.lastFour}`,
          createdAt: new Date(key.createdAt).toISOString(),
          expiresAt: key.expiresAt ? new Date(key.expiresAt).toISOString() : "never",
          revokedAt: key.revokedAt ? new Date(key.revokedAt).toISOString() : null,
        })),
      };
    },
  },
  {
    name: "muggle-remote-auth-api-key-get",
    description: "Get details of a specific API key by ID.",
    inputSchema: schemas.ApiKeyGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ApiKeyGetInputSchema>;
      return {
        method: "GET",
        path: `${API_KEY_PREFIX}/${toolInput.apiKeyId}`,
      };
    },
    mapFromUpstream: (response) => {
      const key = response.data as {
        id: string;
        name: string | null;
        status: string;
        prefix: string;
        lastFour: string;
        createdAt: number;
        expiresAt: number | null;
        revokedAt: number | null;
      };

      return {
        success: true,
        apiKey: {
          id: key.id,
          name: key.name,
          status: key.status,
          hint: `${key.prefix}...${key.lastFour}`,
          createdAt: new Date(key.createdAt).toISOString(),
          expiresAt: key.expiresAt ? new Date(key.expiresAt).toISOString() : "never",
          revokedAt: key.revokedAt ? new Date(key.revokedAt).toISOString() : null,
        },
      };
    },
  },
  {
    name: "muggle-remote-auth-api-key-revoke",
    description: "Revoke an API key. The key will immediately stop working. Use muggle-remote-auth-api-key-list to find the key ID first.",
    inputSchema: schemas.ApiKeyRevokeInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ApiKeyRevokeInputSchema>;
      return {
        method: "DELETE",
        path: `${API_KEY_PREFIX}/${toolInput.apiKeyId}`,
      };
    },
    mapFromUpstream: () => {
      return {
        success: true,
        message: "API key revoked successfully. It will no longer work for authentication.",
      };
    },
  },
];

const userFeedbackTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-user-feedback-create",
    description:
      "Submit user feedback on a generated action script — either the whole script (targetType='actionScript', targetId=actionScriptId) or a specific step (targetType='step', targetId=`${actionScriptId}:${stepIndex}` with 0-based stepIndex). Persists the feedback and triggers an async feedback-analysis workflow that may regenerate the script in the cloud. A script generated on the user's machine is never regenerated there, and nothing happens for it until it runs locally: the response's localRegenerationTestCaseIds names the target when it is one, and the entry's outcome names similar test cases once the analysis ends. The response includes the saved feedback, localRegenerationTestCaseIds and, when the analysis workflow was started, a feedbackAnalysisWorkflowRuntimeId for polling.",
    inputSchema: schemas.UserFeedbackCreateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.UserFeedbackCreateInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/user-feedback`,
        body: {
          projectId: toolInput.projectId,
          target: toolInput.target,
          feedbackText: toolInput.feedbackText,
          canRegenerateLocally: true,
        },
      };
    },
  },
  {
    name: "muggle-remote-user-feedback-list",
    description:
      "List active user feedback entries for a project. Optionally narrow by exactly one of actionScriptId / testScriptId / testCaseId / useCaseId — the typical query is 'show me feedback on this test case (or test script, or use case).' Supports limit/offset pagination. Response: { feedback: IUserFeedback[], total: number, hasMore: boolean }.",
    inputSchema: schemas.UserFeedbackListInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.UserFeedbackListInputSchema>;
      return {
        method: "GET",
        path: `${MUGGLE_TEST_PREFIX}/user-feedback`,
        queryParams: {
          projectId: toolInput.projectId,
          actionScriptId: toolInput.actionScriptId,
          testScriptId: toolInput.testScriptId,
          testCaseId: toolInput.testCaseId,
          useCaseId: toolInput.useCaseId,
          limit: toolInput.limit,
          offset: toolInput.offset,
        },
      };
    },
  },
  {
    name: "muggle-remote-user-feedback-delete",
    description: "Soft-delete a user feedback entry by ID. Returns 204 on success.",
    inputSchema: schemas.UserFeedbackDeleteInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.UserFeedbackDeleteInputSchema>;
      return {
        method: "DELETE",
        path: `${MUGGLE_TEST_PREFIX}/user-feedback/${toolInput.feedbackId}`,
      };
    },
  },
];

const tasteProfileTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-taste-profile-upload",
    description:
      "Upload the local taste profile (from muggle-local-taste-profile-set): Muggle Test runs use its product taste as guidance, and Code and Email taste are stored with it but never served to runs. Resolves each row's examples and newest evidence excerpts from its context entry (~/.muggle-ai/taste/context.json) and sends them inline; the prose context and signal references stay on this machine. Screens every statement, scope, example and evidence excerpt first, redacting API keys, tokens, JWTs, private keys, emails and password-like key=value pairs, and masks profanity (the local profile keeps the original words); the raw signal journal is never sent, only the short excerpts the profile cites as evidence. Way-of-working preferences, creation times and repeat corrections stay on this machine. Chat-derived preferences stay too unless the tasteChatUpload preference is 'always', which uploads them through the same screen; 'ask' and 'never' keep them local, and keptLocalChatPreferenceCount says how many stayed for that reason only (keptLocalPreferenceCount counts every preference kept local). A server that still counts evidence and examples against the allowance and refuses the upload for size gets it again with one excerpt per row, then without examples. An upload that would drop more than a quarter of a section's preferences or of their summed signalCount, against the server copy (a server preference a sent row absorbed by convergence counts as carried on), returns outcome 'held-shrink' with shrunkSections naming the dropped statements and sends nothing; show them to the user and call again with hasUserConfirmedShrink: true only if they agree. Honors the tasteProfileUpload preference: 'never' refuses, 'ask' returns outcome 'needs-consent' with the screened profile until called with hasUserApprovedThisUpload: true, 'always' uploads. A server that does not accept a later discipline (Code, Email) yet gets everything else, with heldBackDisciplines naming what stayed on this machine, so tell the user. Replaces each uploaded section remotely and keeps the rest; records each section's upload state and re-renders the readable ~/.muggle-ai/taste/profile.md. Returns { outcome, message, redactionCount, keptLocalPreferenceCount, keptLocalChatPreferenceCount, heldBackDisciplines, hasUploadedUserSection, uploadedProjectIds, shrunkSections, remoteProfile }.",
    inputSchema: schemas.TasteProfileUploadInputSchema,
    mapToUpstream: () => {
      throw new Error("LOCAL_HANDLER_ONLY");
    },
    localHandler: async (input, correlationId) => {
      const toolInput = input as z.infer<typeof schemas.TasteProfileUploadInputSchema>;
      return uploadTasteProfileAsync({
        hasUserApprovedThisUpload: toolInput.hasUserApprovedThisUpload ?? false,
        hasUserConfirmedShrink: toolInput.hasUserConfirmedShrink ?? false,
        correlationId: correlationId,
      });
    },
  },
  {
    name: "muggle-remote-taste-profile-get",
    description:
      "Get the caller's uploaded taste profile. Without projectId: { userSection, projectSections }. With projectId: { userSection, projectSection }, the two blocks a run for that project reads. A section never uploaded is null.",
    inputSchema: schemas.TasteProfileGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TasteProfileGetInputSchema>;
      return {
        method: "GET",
        path: TASTE_PROFILE_PATH,
        queryParams: { projectId: toolInput.projectId },
      };
    },
  },
  {
    name: "muggle-remote-taste-profile-delete",
    description:
      "Delete the caller's uploaded taste profile, or only one project's section when projectId is given. Future runs stop using what was deleted. The local profile is untouched; clear it with muggle-local-taste-profile-clear.",
    inputSchema: schemas.TasteProfileDeleteInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.TasteProfileDeleteInputSchema>;
      return {
        method: "DELETE",
        path: TASTE_PROFILE_PATH,
        queryParams: { projectId: toolInput.projectId },
      };
    },
    mapFromUpstream: (_response, input) => {
      const toolInput = input as z.infer<typeof schemas.TasteProfileDeleteInputSchema>;
      return {
        success: true,
        message: toolInput.projectId
          ? `Deleted the uploaded taste section for project ${toolInput.projectId}.`
          : "Deleted the uploaded taste profile.",
      };
    },
  },
];

const bugReportTools: IQaToolDefinition[] = [
  {
    name: BUG_REPORT_CREATE_TOOL_NAME,
    description:
      "File a bug report about Muggle AI itself (the harness, a run, the dashboard, billing) for the Muggle team. Takes title, description, severity and optional steps / expected / actual, screenshotPaths read from this machine (images only, at most 5, 5 MB each) and clientContext from muggle-local-bug-report-context-get; secret-looking context values are dropped before sending. Not for a generated test script that did the wrong thing: that is muggle-remote-user-feedback-create. Returns the report with its bugReportId and shortId (e.g. BUG-4821) plus dashboardUrl to the ticket. Ten reports per hour per user.",
    inputSchema: schemas.BugReportCreateInputSchema,
    dashboardLink: linkToCreatedBugReport,
    mapToUpstream: (input) => buildBugReportCreateCall(input as z.infer<typeof schemas.BugReportCreateInputSchema>),
  },
  {
    name: "muggle-remote-bug-report-list",
    description:
      "List the signed-in user's own bug reports, newest activity first. Response: { items: [{ bugReportId, shortId, title, status, severity, priority, source, createdAtMs, updatedAtMs, lastActivityAtMs, hasFilerReplySinceTriage }], nextCursor }. Pass nextCursor back as cursor for the next page. Use it to find a bugReportId from a shortId like BUG-4821.",
    inputSchema: schemas.BugReportListInputSchema,
    dashboardLink: linkToBugReports,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.BugReportListInputSchema>;
      return {
        method: "GET",
        path: BUG_REPORTS_PATH,
        queryParams: {
          pageSize: toolInput.pageSize,
          cursor: toolInput.cursor,
        },
      };
    },
  },
  {
    name: "muggle-remote-bug-report-get",
    description:
      "Get one of the user's bug reports with its public timeline. Response: { report, activities: [{ kind, actorKind, actorDisplayName, message, fromStatus, toStatus, screenshots, createdAtMs }] } plus dashboardUrl. Takes the bugReportId, not the shortId.",
    inputSchema: schemas.BugReportGetInputSchema,
    dashboardLink: linkToInputBugReport,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.BugReportGetInputSchema>;
      return {
        method: "GET",
        path: `${BUG_REPORTS_PATH}/${encodeURIComponent(toolInput.bugReportId)}`,
      };
    },
  },
  {
    name: "muggle-remote-bug-report-reply",
    description:
      "Post the user's reply on one of their bug reports, with optional screenshotPaths read from this machine (images only, at most 5, 5 MB each). A reply on a needs_info ticket returns it to triaged; on a fixed or closed ticket it reopens it within 14 days, and after that the backend refuses with bug_report_reopen_window_elapsed: file a new report naming the old shortId instead. Returns the new timeline activity.",
    inputSchema: schemas.BugReportReplyInputSchema,
    dashboardLink: linkToInputBugReport,
    mapToUpstream: (input) => buildBugReportReplyCall(input as z.infer<typeof schemas.BugReportReplyInputSchema>),
  },
];

const authTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-auth-register",
    description:
      "Create a new Muggle AI account from an email and password and start using E2E features on the free plan immediately — no browser, no human step. Verifying the address on that account upgrades it to the Starter package for free and permanently, raising the monthly token allowance tenfold; the account keeps working unverified, with less. Use this when there is no account yet; use muggle-remote-auth-login when one already exists. The API key it returns is stored automatically, so remote tools work straight afterwards.",
    inputSchema: schemas.AuthRegisterInputSchema,
    requiresAuth: false,
    mapToUpstream: () => {
      throw new Error("LOCAL_HANDLER_ONLY");
    },
    localHandler: async (input) => {
      const authRegisterInput = input as z.infer<typeof schemas.AuthRegisterInputSchema>;
      return registerAccount(authRegisterInput.email, authRegisterInput.password);
    },
  },
  {
    name: "muggle-remote-auth-status",
    description: "Check current authentication status: whether you're logged in, which credential is in effect (credentialSource: api-key-env, api-key-file, oauth-session) and when an OAuth session expires. An API key alone counts as logged in.",
    inputSchema: schemas.EmptyInputSchema,
    requiresAuth: false,
    mapToUpstream: () => {
      throw new Error("LOCAL_HANDLER_ONLY");
    },
    localHandler: async () => {
      const status = await resolveEffectiveAuthStatusAsync();
      const isApiKeySource = isApiKeyCredentialSource(status.credentialSource);

      if (status.isApiKeyRejected) {
        return {
          authenticated: false,
          credentialSource: status.credentialSource,
          message: API_KEY_REJECTED_STATUS_MESSAGE,
        };
      }

      if (!status.authenticated) {
        return {
          authenticated: false,
          credentialSource: status.credentialSource,
          message: "Not authenticated. Use muggle-remote-auth-login to authenticate.",
        };
      }

      return {
        authenticated: true,
        credentialSource: status.credentialSource,
        isVerified: status.isVerified,
        email: status.email,
        userId: status.userId,
        expiresAt: status.expiresAt,
        isExpired: status.isExpired,
        ...(isApiKeySource && !status.isVerified && { message: API_KEY_UNVERIFIED_STATUS_MESSAGE }),
      };
    },
  },
  {
    name: AUTH_LOGIN_TOOL_NAME,
    description: "Start authentication with the Muggle Test service. Opens a browser-based login flow and waits for confirmation by default. If login is still pending after the wait timeout, use muggle-remote-auth-poll to finish authentication.",
    inputSchema: schemas.AuthLoginInputSchema,
    requiresAuth: false,
    mapToUpstream: () => {
      throw new Error("LOCAL_HANDLER_ONLY");
    },
    localHandler: async (input) => {
      const toolInput = input as z.infer<typeof schemas.AuthLoginInputSchema>;
      const authService = getAuthService();

      const deviceCodeResponse = await authService.startDeviceCodeFlow({
        forceNewSession: toolInput.forceNewSession,
      });
      const waitForCompletion = toolInput.waitForCompletion ?? true;

      if (!waitForCompletion) {
        return {
          status: "pending",
          deviceCode: deviceCodeResponse.deviceCode,
          userCode: deviceCodeResponse.userCode,
          verificationUri: deviceCodeResponse.verificationUri,
          browserOpened: deviceCodeResponse.browserOpened,
          message: "Login started. Complete authentication in your browser, then call muggle-remote-auth-poll.",
        };
      }

      const pollResult = await authService.waitForDeviceCodeAuthorization({
        deviceCode: deviceCodeResponse.deviceCode,
        intervalSeconds: deviceCodeResponse.interval,
        timeoutMs: toolInput.timeoutMs,
      });

      if (pollResult.status === DeviceCodePollStatus.Complete) {
        return {
          status: "complete",
          success: true,
          email: pollResult.email,
          message: "Login successful. You are now authenticated.",
        };
      }
      assertSignInCanContinue(pollResult);

      return {
        status: pollResult.status,
        message: pollResult.message,
      };
    },
  },
  {
    name: AUTH_POLL_TOOL_NAME,
    description: "Poll for login completion after starting the login flow with muggle-remote-auth-login. Call this after the user completes authentication in their browser.",
    inputSchema: schemas.AuthPollInputSchema,
    requiresAuth: false,
    mapToUpstream: () => {
      throw new Error("LOCAL_HANDLER_ONLY");
    },
    localHandler: async (input) => {
      const toolInput = input as z.infer<typeof schemas.AuthPollInputSchema>;
      const authService = getAuthService();

      const deviceCode = toolInput.deviceCode ?? authService.getPendingDeviceCode();

      if (!deviceCode) {
        return {
          error: "NO_PENDING_LOGIN",
          message: "No pending login found. Please start a new login with muggle-remote-auth-login.",
        };
      }

      const devicePollOutcome = await authService.pollDeviceCode(deviceCode);

      if (devicePollOutcome.status === DeviceCodePollStatus.Complete) {
        return {
          status: "complete",
          success: true,
          email: devicePollOutcome.email,
          message: "Login complete. You are now authenticated.",
        };
      }
      assertSignInCanContinue(devicePollOutcome);

      return {
        status: devicePollOutcome.status,
        message: devicePollOutcome.message,
      };
    },
  },
  {
    name: "muggle-remote-auth-logout",
    description: "Log out and clear stored credentials.",
    inputSchema: schemas.EmptyInputSchema,
    requiresAuth: false,
    mapToUpstream: () => {
      throw new Error("LOCAL_HANDLER_ONLY");
    },
    localHandler: async () => {
      const authService = getAuthService();
      const didLogout = authService.logout();

      if (didLogout) {
        return { success: true, message: "Successfully logged out." };
      }

      return { success: false, message: "No active session to log out from." };
    },
  },
];

const iosPoolTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-ios-build-upload",
    description:
      "Upload a zipped .app iOS simulator build to a project from a path on this machine. The archive is hashed and streamed from disk; returns the stored artifact, whose digest muggle-remote-ios-run-create takes.",
    inputSchema: schemas.IosBuildUploadInputSchema,
    mapToUpstream: (input) => buildIosBuildUploadCall(input as schemas.IosBuildUploadInput),
  },
  {
    name: "muggle-remote-ios-build-list",
    description: "List the iOS simulator builds stored for a project, newest first, with digest, bundle id, branch and commit.",
    inputSchema: schemas.IosBuildListInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as schemas.IosBuildListInput;
      return {
        method: "GET",
        path: `${IOS_POOL_PREFIX}/projects/${encodeURIComponent(toolInput.projectId)}/artifacts`,
      };
    },
  },
  {
    name: "muggle-remote-ios-run-create",
    description:
      "Queue an iOS acceptance run of an uploaded build on a simulator: a plain-language task, or an existing use case or test case. Returns the queued run; open muggle-local-ios-run-view-open on it to watch it live, and poll muggle-remote-ios-run-get until isFinished.",
    inputSchema: schemas.IosRunCreateInputSchema,
    mapToUpstream: (input) => buildIosRunCreateCall(input as schemas.IosRunCreateInput),
    mapFromUpstream: mapIosRun,
  },
  {
    name: "muggle-remote-ios-run-get",
    description:
      "Read an iOS run: its machinery status (queued, running, completed, infra_error, timed_out, cancelled) and, separately, its test verdict (passed, failed, goal_unachievable; null until published). viewUrl is the run's own dashboard page once the run is recorded, as a web run's is.",
    inputSchema: schemas.IosRunReadInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as schemas.IosRunReadInput;
      return {
        method: "GET",
        path: `${IOS_POOL_PREFIX}/runs/${encodeURIComponent(toolInput.runId)}`,
      };
    },
    mapFromUpstream: mapIosRun,
  },
  {
    name: "muggle-remote-ios-run-steps-get",
    description: "Read an iOS run's step events in order: what the agent did at each step, its outcome, where a tap landed, and the digest of the screen the step ended on.",
    inputSchema: schemas.IosRunReadInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as schemas.IosRunReadInput;
      return {
        method: "GET",
        path: `${IOS_POOL_PREFIX}/runs/${encodeURIComponent(toolInput.runId)}/steps`,
      };
    },
  },
  {
    name: "muggle-remote-ios-run-publish",
    description:
      "Publish a finished iOS run the way a local web run is published: reads the run, its steps and their screenshots from the relay this MCP points at (the stack that ran it), stores the screenshots in the run screenshot store, and records the run under its test case in the run record web runs share, with the app build and device in place of a URL. Returns { runId, viewUrl, actionScriptId, workflowRunId, storedScreenshotCount, missingScreenshotDigests }; viewUrl is the run's own dashboard page, the link a walkthrough entry uses. Publishing a run twice returns its existing record.",
    inputSchema: schemas.IosRunPublishInputSchema,
    mapToUpstream: () => {
      throw new Error("LOCAL_HANDLER_ONLY");
    },
    localHandler: async (input, correlationId) => {
      const toolInput = input as schemas.IosRunPublishInput;
      const credentials = await getCallerCredentialsAsync();
      return publishIosRunAsync({
        runId: toolInput.runId,
        source: createRelayIosRunSource({ runId: toolInput.runId, credentials: credentials, correlationId: correlationId }),
        useCaseId: toolInput.useCaseId,
        testCaseId: toolInput.testCaseId,
        credentials: credentials,
        correlationId: correlationId,
        nowMs: Date.now(),
      });
    },
  },
];

const projectSettingsTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-project-workflow-config-get",
    description:
      "Get the workflow settings saved on a project — model tier, memory switches and max runtimes — which its runs inherit unless a use case, test case or run overrides them. Response shape: { projectId, isSaved, workflowParams: { llm?: { tier }, memory?: { enableSharedTestMemory?, enableEverMemOS? }, maxRunTimeMs?: { <workflow kind>: ms } } }. isSaved is false, with empty workflowParams, when the project saves none: its runs inherit the user-level settings, else the defaults.",
    inputSchema: schemas.ProjectWorkflowConfigTargetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectWorkflowConfigTargetInputSchema>;
      return {
        method: "GET",
        path: buildProjectWorkflowConfigPath(toolInput.projectId),
      };
    },
    mapFromUpstream: (response, input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectWorkflowConfigTargetInputSchema>;
      const savedConfig = response.data as { workflowParams?: Record<string, unknown> };
      return { projectId: toolInput.projectId, isSaved: true, workflowParams: savedConfig.workflowParams ?? {} };
    },
    mapNotFound: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectWorkflowConfigTargetInputSchema>;
      return { projectId: toolInput.projectId, isSaved: false, workflowParams: {} };
    },
  },
  {
    name: "muggle-remote-project-workflow-config-update",
    description:
      "Change the workflow settings saved on a project, which its runs inherit unless a use case, test case or run overrides them. modelTier sets the model tier, or with null clears it. Each settings group is replaced whole: passing enableSharedTestMemory or enableEverMemOS rewrites the memory group, so a memory switch left out is cleared, and maxRunTimeMs replaces every stored max runtime. Read the current settings with muggle-remote-project-workflow-config-get and pass back those to keep; groups not passed stay unchanged. Returns the config saved on the project: { id, entityType, entityId, workflowParams, createdAt, updatedAt }.",
    inputSchema: schemas.ProjectWorkflowConfigUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectWorkflowConfigUpdateInputSchema>;
      return {
        method: "PUT",
        path: buildProjectWorkflowConfigPath(toolInput.projectId),
        body: buildProjectWorkflowConfigUpdateBody(toolInput),
      };
    },
  },
  {
    name: "muggle-remote-project-workflow-config-delete",
    description:
      "Delete every workflow setting saved on a project — model tier, memory switches and max runtimes together — so its runs inherit the user-level settings, else the defaults. Confirm with the user first. Returns { projectId, isDeleted: true }.",
    inputSchema: schemas.ProjectWorkflowConfigTargetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectWorkflowConfigTargetInputSchema>;
      return {
        method: "DELETE",
        path: buildProjectWorkflowConfigPath(toolInput.projectId),
      };
    },
    mapFromUpstream: (_response, input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectWorkflowConfigTargetInputSchema>;
      return { projectId: toolInput.projectId, isDeleted: true };
    },
  },
  {
    name: "muggle-remote-project-feature-flags-get",
    description:
      "Get a project lane's feature flags: every flag a test case may run with (enabledValues), the flags a test case that picks none runs with (defaultValues), and named flag sets (valueGroups). Response shape: { projectId, runEnvironmentType, featureFlags: { enabledValues, defaultValues, valueGroups } }. Change them with muggle-remote-project-feature-flags-update.",
    inputSchema: schemas.ProjectFeatureFlagsGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectFeatureFlagsGetInputSchema>;
      return {
        method: "GET",
        path: buildProjectTestSpecPath(toolInput.projectId),
        queryParams: { type: toolInput.runEnvironmentType ?? schemas.RunEnvironment.Remote },
      };
    },
    mapFromUpstream: mapProjectFeatureFlags,
  },
  {
    name: "muggle-remote-project-feature-flags-update",
    description:
      "Change a project lane's feature flags. Each field passed replaces that list or map whole and the others stay, so read the current flags with muggle-remote-project-feature-flags-get and pass back those to keep; defaultValues and every valueGroups member must be in enabledValues. Mints the lane's next project test spec version and re-resolves every test case on the lane: a test case whose flags change gets new runSettings records, which need new scripts, and its dropped records stop running, so tell the user before changing flags on a project with tests. Response shape: { projectTestSpec, testCasesResolved, createdRunSettingsIds, invalidatedRunSettingsIds, unchangedCount }.",
    inputSchema: schemas.ProjectFeatureFlagsUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectFeatureFlagsUpdateInputSchema>;
      return {
        method: "PUT",
        path: buildProjectTestSpecPath(toolInput.projectId),
        body: buildFeatureFlagsUpdateBody(toolInput),
      };
    },
  },
  {
    name: "muggle-remote-run-settings-bump",
    description:
      "Change a project lane's run settings — the managed login profile, user secrets and workflow files every run on the lane uses — by minting the lane's next version; a run already started keeps the version it pinned. managedProfile points profile fields at secrets and leaves the fields it omits unchanged; userSecrets and workflowFiles each replace their whole list; fields not passed carry forward. Returns the new version: { id, projectId, laneType, version, managedProfile, userSecrets, workflowFiles, createdAt }.",
    inputSchema: schemas.RunSettingsBumpInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.RunSettingsBumpInputSchema>;
      const body: Record<string, unknown> = {};
      if (toolInput.managedProfile !== undefined) body.managedProfile = toolInput.managedProfile;
      if (toolInput.userSecrets !== undefined) body.userSecrets = toolInput.userSecrets;
      if (toolInput.workflowFiles !== undefined) body.workflowFiles = toolInput.workflowFiles;
      return {
        method: "POST",
        path: `${buildProjectRunSettingsPath(toolInput.projectId)}/bump`,
        queryParams: { type: toolInput.runEnvironmentType ?? schemas.RunEnvironment.Remote },
        body: body,
      };
    },
  },
  {
    name: "muggle-remote-managed-profile-regenerate",
    description:
      "Replace a project lane's managed login profile with a freshly generated identity — a new email, password and other identity secrets — in the lane's next run settings version. Tests then act as a new account, so data the old account built up is no longer reached and tests that rely on it may fail until it is rebuilt; confirm with the user first. Pass workflowRunId to move that run onto the new version. Returns the new run settings version, shaped as muggle-remote-run-settings-bump returns it.",
    inputSchema: schemas.ManagedProfileRegenerateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ManagedProfileRegenerateInputSchema>;
      return {
        method: "POST",
        path: `${buildProjectRunSettingsPath(toolInput.projectId)}/regenerate-profile`,
        queryParams: {
          type: toolInput.runEnvironmentType ?? schemas.RunEnvironment.Remote,
          workflowRunId: toolInput.workflowRunId,
        },
      };
    },
  },
  {
    name: "muggle-remote-managed-profile-field-set",
    description:
      "Point one field of a project lane's managed login profile, such as the phone number or authenticator (TOTP) secret a run captured, at a secret, on top of the run settings version baseProjectResourcesId; mints the lane's next version. Pass workflowRunId to move that run onto it. Returns the new run settings version, shaped as muggle-remote-run-settings-bump returns it.",
    inputSchema: schemas.ManagedProfileFieldSetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ManagedProfileFieldSetInputSchema>;
      return {
        method: "POST",
        path: `${buildProjectRunSettingsPath(toolInput.projectId)}/managed-profile-field`,
        queryParams: {
          type: toolInput.runEnvironmentType ?? schemas.RunEnvironment.Remote,
          workflowRunId: toolInput.workflowRunId,
        },
        body: {
          baseProjectResourcesId: toolInput.baseProjectResourcesId,
          fieldName: toolInput.fieldName,
          secretId: toolInput.secretId,
        },
      };
    },
  },
  {
    name: "muggle-remote-project-pin",
    description:
      "Pin a project in the caller's own project list; other users' lists are unaffected. Response shape: { pinnedProjectIds }.",
    inputSchema: schemas.ProjectPinInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectPinInputSchema>;
      return {
        method: "PUT",
        path: buildProjectPinPath(toolInput.projectId),
      };
    },
  },
  {
    name: "muggle-remote-project-unpin",
    description: "Unpin a project from the caller's own project list. Response shape: { pinnedProjectIds }.",
    inputSchema: schemas.ProjectPinInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectPinInputSchema>;
      return {
        method: "DELETE",
        path: buildProjectPinPath(toolInput.projectId),
      };
    },
  },
];

const scheduleTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-schedule-update",
    description:
      "Change a scheduled bulk replay (listed by muggle-remote-wf-list-ts-replay-bulk-runtimes): its name, weekly schedule, namePrefix, limit or repeatPerTestCase, or pause it (status PAUSED) and resume it (ACTIVE). Only the schedule's owner, the user who started it, may change it. schedule replaces the stored schedule whole and the run interval is derived from it; the project and test cases it replays stay fixed; omitted fields stay unchanged. Returns the updated workflow runtime.",
    inputSchema: schemas.ScheduleUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ScheduleUpdateInputSchema>;
      return {
        method: "PUT",
        path: buildScheduleRuntimePath(toolInput.workflowRuntimeId),
        body: buildScheduleUpdateBody(toolInput),
      };
    },
  },
  {
    name: "muggle-remote-schedule-delete",
    description:
      "Permanently delete a scheduled bulk replay so it never runs again. Only the schedule's owner, the user who started it, may delete it. Confirm with the user first; to stop it for a while, pause it with muggle-remote-schedule-update instead. Response shape: { message, id }.",
    inputSchema: schemas.ScheduleDeleteInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ScheduleDeleteInputSchema>;
      return {
        method: "DELETE",
        path: buildScheduleRuntimePath(toolInput.workflowRuntimeId),
      };
    },
  },
];

const integrationTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-slack-channel-list",
    description:
      "List the channels of the Slack workspace connected to a project, to pick where its reports post. Response shape: { channels, workspaceName }. Connecting Slack the first time is an OAuth sign-in in the Muggle dashboard, not available here; a project without Slack returns an error saying so.",
    inputSchema: schemas.ProjectIntegrationTargetInputSchema,
    dashboardLink: linkToInputProjectPage(DashboardPage.Report),
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectIntegrationTargetInputSchema>;
      return {
        method: "GET",
        path: SLACK_CHANNELS_PATH,
        queryParams: { projectId: toolInput.projectId },
      };
    },
  },
  {
    name: "muggle-remote-slack-channel-set",
    description:
      "Set the Slack channel a project's reports post to, and turn on Slack delivery for the project. Requires Slack already connected in the Muggle dashboard. Response shape: { success }.",
    inputSchema: schemas.SlackChannelSetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.SlackChannelSetInputSchema>;
      const body: Record<string, unknown> = { projectId: toolInput.projectId, channelId: toolInput.channelId };
      if (toolInput.channelName !== undefined) body.channelName = toolInput.channelName;
      return {
        method: "POST",
        path: SLACK_CHANNEL_PATH,
        body: body,
      };
    },
  },
  {
    name: "muggle-remote-slack-disconnect",
    description:
      "Disconnect Slack from a project: its reports stop posting to Slack and the saved workspace connection is removed, so reconnecting needs the OAuth sign-in in the Muggle dashboard again. Confirm with the user first. Response shape: { success }.",
    inputSchema: schemas.ProjectIntegrationTargetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectIntegrationTargetInputSchema>;
      return {
        method: "DELETE",
        path: SLACK_CONNECTION_PATH,
        queryParams: { projectId: toolInput.projectId },
      };
    },
  },
  {
    name: "muggle-remote-github-repository-list",
    description:
      "List the repositories the GitHub App connected to a project can reach. Response shape: { repositories: [{ id, name, fullName, owner, private, defaultBranch }] }. Connecting GitHub the first time is done in the Muggle dashboard, not available here; a project without GitHub returns NOT_FOUND.",
    inputSchema: schemas.ProjectIntegrationTargetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectIntegrationTargetInputSchema>;
      return {
        method: "GET",
        path: `${buildProjectGithubPath(toolInput.projectId)}/repositories`,
      };
    },
  },
  {
    name: "muggle-remote-github-config-set",
    description:
      "Set the repository, and optionally the pull request, a project's GitHub reports post to. Requires GitHub already connected in the Muggle dashboard. Omitting pullRequestNumber clears any stored one. Response shape: { success }.",
    inputSchema: schemas.GithubConfigSetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.GithubConfigSetInputSchema>;
      const body: Record<string, unknown> = { owner: toolInput.owner, repo: toolInput.repo };
      if (toolInput.pullRequestNumber !== undefined) body.pullRequestNumber = toolInput.pullRequestNumber;
      return {
        method: "PUT",
        path: `${buildProjectGithubPath(toolInput.projectId)}/config`,
        body: body,
      };
    },
  },
  {
    name: "muggle-remote-github-disconnect",
    description:
      "Disconnect GitHub from a project: its reports stop posting to GitHub and the connection is removed, so reconnecting needs the Muggle dashboard again. Confirm with the user first. Response shape: { success }.",
    inputSchema: schemas.ProjectIntegrationTargetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectIntegrationTargetInputSchema>;
      return {
        method: "DELETE",
        path: buildProjectGithubPath(toolInput.projectId),
      };
    },
  },
];

const projectAccessTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-project-access-list",
    description:
      "List who has access to a project and with which role. Response shape: [{ id, projectId, principalType, principalId, role, grantedByUserId, createdAt }].",
    inputSchema: schemas.ProjectAccessListInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectAccessListInputSchema>;
      return {
        method: "GET",
        path: buildProjectAccessPath(toolInput.projectId),
      };
    },
  },
  {
    name: "muggle-remote-project-access-grant",
    description:
      "Give a user or team access to a project, or change the role of one that has it. The owner cannot be granted a role; ownership moves only with muggle-remote-project-ownership-transfer. To add someone by email, use muggle-remote-project-invite. Returns the saved grant, shaped as one muggle-remote-project-access-list entry.",
    inputSchema: schemas.ProjectAccessGrantInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectAccessGrantInputSchema>;
      return {
        method: "POST",
        path: buildProjectAccessPath(toolInput.projectId),
        body: {
          principalType: toolInput.principalType,
          principalId: toolInput.principalId,
          role: toolInput.role,
        },
      };
    },
  },
  {
    name: "muggle-remote-project-access-revoke",
    description:
      "Remove a user's or team's access to a project; they can no longer open it. Confirm with the user first. Returns { projectId, principalType, principalId, isRevoked: true }.",
    inputSchema: schemas.ProjectAccessRevokeInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectAccessRevokeInputSchema>;
      return {
        method: "DELETE",
        path: buildProjectAccessPath(toolInput.projectId),
        body: { principalType: toolInput.principalType, principalId: toolInput.principalId },
      };
    },
    mapFromUpstream: (_response, input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectAccessRevokeInputSchema>;
      return {
        projectId: toolInput.projectId,
        principalType: toolInput.principalType,
        principalId: toolInput.principalId,
        isRevoked: true,
      };
    },
  },
  {
    name: "muggle-remote-project-invite",
    description:
      "Invite someone to a project by email with a role. This SENDS AN EMAIL to that address and grants the role at once; an address with no Muggle account gets a new account and a link to set its password. Confirm the address and role with the user first. Response shape: { granted, email }.",
    inputSchema: schemas.ProjectInviteInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectInviteInputSchema>;
      return {
        method: "POST",
        path: `${buildProjectAccessPath(toolInput.projectId)}/invite`,
        body: { email: toolInput.email, role: toolInput.role },
      };
    },
  },
  {
    name: "muggle-remote-project-invitation-list",
    description:
      "List the email invitations sent for a project. Returns up to 10 items per page by default (max 100), as { data: [{ id, projectId, email, role, inviterUserId, expiresAt, createdAt, acceptedAt }], page, pageSize, totalCount, totalPages, hasMore } — check hasMore to decide whether to fetch more pages.",
    inputSchema: schemas.ProjectInvitationListInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectInvitationListInputSchema>;
      return {
        method: "GET",
        path: `${buildProjectAccessPath(toolInput.projectId)}/invitations`,
        queryParams: {
          paginated: true,
          page: toolInput.page,
          pageSize: toolInput.pageSize,
          sortBy: toolInput.sortBy,
          sortOrder: toolInput.sortOrder,
        },
      };
    },
  },
  {
    name: "muggle-remote-project-ownership-transfer",
    description:
      "Make another user the owner of a project. Only the current owner can do this, and only the new owner can reverse it: the previous owner becomes a MAINTAINER, and the schedules they created on the project move to the new owner. Confirm with the user first. Returns { projectId, newOwnerUserId, isTransferred: true }.",
    inputSchema: schemas.ProjectOwnershipTransferInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectOwnershipTransferInputSchema>;
      return {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/projects/${toolInput.projectId}/transfer-ownership`,
        body: { newOwnerUserId: toolInput.newOwnerUserId },
      };
    },
    mapFromUpstream: (_response, input) => {
      const toolInput = input as z.infer<typeof schemas.ProjectOwnershipTransferInputSchema>;
      return { projectId: toolInput.projectId, newOwnerUserId: toolInput.newOwnerUserId, isTransferred: true };
    },
  },
];

const reportGenerationTools: IQaToolDefinition[] = [
  {
    name: "muggle-remote-report-generation-list",
    description:
      "List a project's report generation workflows, to find the workflowId muggle-remote-report-generation-get and muggle-remote-report-generation-update take. Returns every match unpaginated: [{ id, name, description, projectId, reportType, createdAt, updatedAt }].",
    inputSchema: schemas.ReportGenerationListInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ReportGenerationListInputSchema>;
      return {
        method: "GET",
        path: REPORT_GENERATION_WORKFLOWS_PATH,
        queryParams: { projectId: toolInput.projectId, reportType: toolInput.reportType },
      };
    },
  },
  {
    name: "muggle-remote-report-generation-get",
    description:
      "Get a report generation workflow: its name, description, project and reportType (summary, detailed, custom or comprehensive).",
    inputSchema: schemas.ReportGenerationGetInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ReportGenerationGetInputSchema>;
      return {
        method: "GET",
        path: buildReportGenerationWorkflowPath(toolInput.workflowId),
      };
    },
  },
  {
    name: "muggle-remote-report-generation-update",
    description:
      "Change a report generation workflow's name, description or reportType; its project never changes. Omitted fields stay unchanged. Returns the updated workflow.",
    inputSchema: schemas.ReportGenerationUpdateInputSchema,
    mapToUpstream: (input) => {
      const toolInput = input as z.infer<typeof schemas.ReportGenerationUpdateInputSchema>;
      const body: Record<string, unknown> = {};
      if (toolInput.name !== undefined) body.name = toolInput.name;
      if (toolInput.description !== undefined) body.description = toolInput.description;
      if (toolInput.reportType !== undefined) body.reportType = toolInput.reportType;
      return {
        method: "PUT",
        path: buildReportGenerationWorkflowPath(toolInput.workflowId),
        body: body,
      };
    },
  },
];

/** All cloud E2E tool definitions (muggle-remote-* prefix). */
export const allQaToolDefinitions: IQaToolDefinition[] = [
  ...projectTools,
  ...projectSettingsTools,
  ...projectAccessTools,
  ...integrationTools,
  ...useCaseTools,
  ...testCaseTools,
  ...testStateTools,
  ...bulkPreviewTools,
  ...testScriptTools,
  ...actionScriptTools,
  ...workflowTools,
  ...scheduleTools,
  ...reportTools,
  ...reportGenerationTools,
  ...secretTools,
  ...prdFileTools,
  ...pricingTools,
  ...walletTools,
  ...recommendationTools,
  ...apiKeyTools,
  ...userFeedbackTools,
  ...bugReportTools,
  ...tasteProfileTools,
  ...iosPoolTools,
  ...authTools,
];

/**
 * Get a cloud E2E tool definition by name.
 * @param name - Tool name.
 * @returns Tool definition or undefined.
 */
export function getQaToolByName(name: string): IQaToolDefinition | undefined {
  return allQaToolDefinitions.find((tool) => tool.name === name);
}

/**
 * Default response mapper.
 * @param response - Upstream response.
 * @returns Response toolInput.
 */
function defaultResponseMapper(response: IUpstreamResponse): unknown {
  return response.data;
}

/**
 * Execute a cloud E2E tool.
 * @param toolName - Tool name.
 * @param input - Tool input.
 * @param correlationId - Correlation ID.
 * @returns Tool result.
 */
export async function executeQaTool(
  toolName: string,
  input: unknown,
  correlationId: string,
): Promise<IMcpToolResult> {
  const logger = createChildLogger(correlationId);
  const tool = getQaToolByName(toolName);

  if (!tool) {
    return {
      content: JSON.stringify({ error: "NOT_FOUND", message: `Unknown tool: ${toolName}` }),
      isError: true,
    };
  }

  const startTime = Date.now();
  safeTrack({
    name: EventName.McpToolInvoked,
    props: { toolName: toolName, toolSurface: ToolSurface.Remote, correlationId: correlationId },
  });

  let outcome: Outcome = Outcome.Success;
  let errorCode: string | undefined;
  try {
    // Validate input
    const validatedInput = tool.inputSchema.parse(input);

    // Check if tool has a local handler
    if (tool.localHandler) {
      const localHandlerOutput = await tool.localHandler(validatedInput, correlationId);
      return {
        content: JSON.stringify(localHandlerOutput),
        isError: false,
      };
    }

    // Get credentials (async with auto-refresh)
    const credentials = await getCallerCredentialsAsync();
    const resolvedInput = await resolveEntityReferencesAsync({
      entityReferenceFields: tool.entityReferenceFields ?? [],
      input: validatedInput as Record<string, unknown>,
      credentials: credentials,
      correlationId: correlationId,
    });

    // Execute upstream call
    try {
      const upstreamCall = tool.mapToUpstream(resolvedInput);
      const client = getPromptServiceClient();
      let response = await client.execute(upstreamCall, credentials, correlationId);
      for (const followUpCall of tool.mapToFollowUpUpstream?.(resolvedInput) ?? []) {
        response = await client.execute(followUpCall, credentials, correlationId);
      }

      // Map response
      const mapper = tool.mapFromUpstream || defaultResponseMapper;
      const mappedResponse = mapper(response, resolvedInput);
      const dashboardLinkTarget = tool.dashboardLink?.(resolvedInput, response) ?? null;
      const toolOutput = dashboardLinkTarget
        ? withDashboardUrl(mappedResponse, buildDashboardUrl(dashboardLinkTarget))
        : mappedResponse;

      return {
        content: JSON.stringify(toolOutput),
        isError: false,
      };
    } catch (error) {
      if (tool.mapNotFound && error instanceof GatewayError && error.code === McpErrorCode.NOT_FOUND) {
        return {
          content: JSON.stringify(tool.mapNotFound(resolvedInput)),
          isError: false,
        };
      }
      if (error instanceof Error && error.message === "RECOMMENDATION_ONLY") {
        // This is a recommendation tool, return static response
        const mapper = tool.mapFromUpstream || defaultResponseMapper;
        const mappedResponse = mapper({ statusCode: 200, data: {}, headers: {} }, resolvedInput);
        return {
          content: JSON.stringify(mappedResponse),
          isError: false,
        };
      }
      throw error;
    }
  } catch (error) {
    outcome = Outcome.Error;
    if (error instanceof GatewayError) {
      errorCode = error.code;
      logger.warn("Tool call failed with gateway error", {
        tool: toolName,
        code: error.code,
        message: error.message,
      });
      return {
        content: JSON.stringify(buildGatewayErrorToolOutput(error)),
        isError: true,
      };
    }

    errorCode = error instanceof Error ? error.name : "UnknownError";
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error("Tool call failed", { tool: toolName, error: errorMessage });
    return {
      content: JSON.stringify({ error: "INTERNAL_ERROR", message: errorMessage }),
      isError: true,
    };
  } finally {
    safeTrack({
      name: EventName.McpToolCompleted,
      props: {
        toolName: toolName,
        toolSurface: ToolSurface.Remote,
        correlationId: correlationId,
        durationMs: Date.now() - startTime,
        outcome: outcome,
        ...(errorCode !== undefined ? { errorCode: errorCode } : {}),
      },
    });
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
