/**
 * Which dashboard page each cloud tool's response is viewable on. Ids come from the validated input
 * when the tool takes them, else from the upstream entity the response returns.
 */

import { DashboardPage, type DashboardLinkTarget, type DashboardProjectPage } from "../../../shared/dashboard-link/index.js";
import type { IUpstreamResponse } from "../../e2e/types.js";

function readStringField(source: unknown, key: string): string | undefined {
  if (source === null || typeof source !== "object") {
    return undefined;
  }
  const fieldValue = (source as Record<string, unknown>)[key];
  return typeof fieldValue === "string" && fieldValue !== "" ? fieldValue : undefined;
}

/**
 * Link every response to the project list.
 * @returns The projects page target.
 */
export function linkToProjects(): DashboardLinkTarget {
  return { page: DashboardPage.Projects };
}

/**
 * Link a tool taking `projectId` to one of that project's pages.
 * @param page - Project page to open.
 * @returns A target builder reading `projectId` from the input.
 */
export function linkToInputProjectPage(page: DashboardProjectPage): (input: unknown) => DashboardLinkTarget | null {
  return (input) => {
    const projectId = readStringField(input, "projectId");
    return projectId ? { page: page, projectId: projectId } : null;
  };
}

/**
 * Link a newly created project to its overview, using the id the response returns.
 * @param _input - Unused; the id only exists once the project does.
 * @param response - Upstream response carrying the created project.
 * @returns The project page target, or null when the response has no id.
 */
export function linkToCreatedProject(_input: unknown, response: IUpstreamResponse): DashboardLinkTarget | null {
  const projectId = readStringField(response.data, "id");
  return projectId ? { page: DashboardPage.Project, projectId: projectId } : null;
}

/**
 * Link a tool taking `projectId` and `testCaseId` to that test case's script details.
 * @param input - Validated tool input.
 * @returns The script-details target, or null when either id is absent.
 */
export function linkToInputScriptDetails(input: unknown): DashboardLinkTarget | null {
  const projectId = readStringField(input, "projectId");
  const testCaseId = readStringField(input, "testCaseId");
  return projectId && testCaseId
    ? { page: DashboardPage.ScriptDetails, projectId: projectId, testCaseId: testCaseId }
    : null;
}

/**
 * Link a fetched test case to its script details; the project comes from the returned test case.
 * @param input - Validated input carrying `testCaseId`.
 * @param response - Upstream response carrying the test case.
 * @returns The script-details target, or null when either id is absent.
 */
export function linkToFetchedTestCase(input: unknown, response: IUpstreamResponse): DashboardLinkTarget | null {
  const projectId = readStringField(response.data, "projectId");
  const testCaseId = readStringField(input, "testCaseId");
  return projectId && testCaseId
    ? { page: DashboardPage.ScriptDetails, projectId: projectId, testCaseId: testCaseId }
    : null;
}

/**
 * Link a fetched test script to its script details, pinned to its action script when it has one.
 * @param _input - Unused; the returned script names its own test case.
 * @param response - Upstream response carrying the test script.
 * @returns The script-details target, or null when the script lacks its project or test case.
 */
export function linkToFetchedTestScript(_input: unknown, response: IUpstreamResponse): DashboardLinkTarget | null {
  const projectId = readStringField(response.data, "projectId");
  const testCaseId = readStringField(response.data, "testCaseId");
  if (!projectId || !testCaseId) {
    return null;
  }
  const actionScriptId = readStringField(response.data, "actionScriptId");
  return {
    page: DashboardPage.ScriptDetails,
    projectId: projectId,
    testCaseId: testCaseId,
    ...(actionScriptId ? { actionScriptId: actionScriptId } : {}),
  };
}

/**
 * Link every response to the viewer's own bug reports.
 * @returns The bug reports page target.
 */
export function linkToBugReports(): DashboardLinkTarget {
  return { page: DashboardPage.BugReports };
}

/**
 * Link a tool taking `bugReportId` to that ticket's page.
 * @param input - Validated tool input.
 * @returns The bug report target, or null when the input has no id.
 */
export function linkToInputBugReport(input: unknown): DashboardLinkTarget | null {
  const bugReportId = readStringField(input, "bugReportId");
  return bugReportId ? { page: DashboardPage.BugReport, bugReportId: bugReportId } : null;
}

/**
 * Link a newly filed bug report to its ticket page, using the id the response returns.
 * @param _input - Unused; the id only exists once the report does.
 * @param response - Upstream response carrying the filed report.
 * @returns The bug report target, or null when the response has no id.
 */
export function linkToCreatedBugReport(_input: unknown, response: IUpstreamResponse): DashboardLinkTarget | null {
  const bugReportId = readStringField(response.data, "bugReportId");
  return bugReportId ? { page: DashboardPage.BugReport, bugReportId: bugReportId } : null;
}

/**
 * Link a tool taking `organizationId` to that organization's billing page.
 * @param input - Validated tool input.
 * @returns The organization billing target, or null when the input has no id.
 */
export function linkToInputOrganizationBilling(input: unknown): DashboardLinkTarget | null {
  const organizationId = readStringField(input, "organizationId");
  return organizationId ? { page: DashboardPage.OrganizationBilling, organizationId: organizationId } : null;
}

/**
 * Link every response to the viewer's personal billing page. The wallet list responses carry no
 * paying-wallet kind, so the organization billing page is never chosen here.
 * @returns The billing page target.
 */
export function linkToBilling(): DashboardLinkTarget {
  return { page: DashboardPage.Billing };
}
