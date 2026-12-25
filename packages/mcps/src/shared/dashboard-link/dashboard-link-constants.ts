import { DashboardPage, type DashboardProjectPage } from "./dashboard-link-types.js";

/** Path segment under `/<projectId>` for each project page; the overview has none. */
export const DASHBOARD_PROJECT_PAGE_SEGMENTS: Record<DashboardProjectPage, string> = {
  [DashboardPage.Project]: "",
  [DashboardPage.TestCases]: "testcases",
  [DashboardPage.Scripts]: "scripts",
  [DashboardPage.Runs]: "runs",
  [DashboardPage.Report]: "report",
};

/** Query key naming which scripts-page modal a link opens. */
export const SCRIPTS_MODAL_QUERY_KEY = "modal";

/** Value of {@link SCRIPTS_MODAL_QUERY_KEY} that opens the script-details modal. */
export const SCRIPT_DETAILS_MODAL_VALUE = "script-details";

/** Query key carrying the test case the script-details modal opens on. */
export const SCRIPTS_MODAL_TEST_CASE_ID_KEY = "testCaseId";

/** Query key pre-selecting one script version in the script-details modal. */
export const SCRIPTS_MODAL_ACTION_SCRIPT_ID_KEY = "actionScriptId";

/** Field a tool response carries its dashboard link in. */
export const DASHBOARD_URL_FIELD = "dashboardUrl";

/** Last segment of the projects base every lane's dashboard URL ends in. */
export const DASHBOARD_PROJECTS_SEGMENT = "/projects";

/** Dashboard segment, beside the projects one, holding the viewer's bug reports. */
export const DASHBOARD_BUG_REPORTS_SEGMENT = "/bug-reports";

/** Dashboard segment, beside the projects one, holding the viewer's personal wallet. */
export const DASHBOARD_BILLING_SEGMENT = "/billing";

/** Dashboard segment, beside the projects one, holding an organization's wallet. */
export const DASHBOARD_ORGANIZATION_BILLING_SEGMENT = "/organization/billing";

/** Query key selecting the organization the organization billing page opens on. */
export const ORGANIZATION_BILLING_ORGANIZATION_ID_KEY = "orgId";
