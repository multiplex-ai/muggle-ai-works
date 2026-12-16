/**
 * Carries an earlier attempt's passed scenarios into this one, so re-running a
 * red job re-runs only the scenarios that did not pass.
 */

import * as fs from "node:fs";
import * as path from "node:path";

import type { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { suiteResultsFileName } from "./suite-report.js";
import type { AgentScenarioReport, SuiteResults } from "./types.js";

/**
 * The passed scenario reports an earlier attempt recorded for one suite, keyed
 * by scenario name and marked carried. A suite with no results file in
 * `carryForwardDir` carries nothing.
 *
 * Output shape: `Map { "stage-3-entry" => { name, passes: 3, runs: 3, passed: true, isCarriedForward: true, … } }`
 *
 * @throws when the suite's results file is not valid JSON.
 */
export function loadCarriedReports(
  carryForwardDir: string,
  suiteStem: string,
  host: HostId,
): Map<string, AgentScenarioReport> {
  const resultsPath = path.join(carryForwardDir, suiteResultsFileName(suiteStem, host));
  const carriedReports = new Map<string, AgentScenarioReport>();
  if (!fs.existsSync(resultsPath)) return carriedReports;
  const earlierResults = JSON.parse(fs.readFileSync(resultsPath, "utf8")) as SuiteResults;
  for (const report of earlierResults.scenarios ?? []) {
    if (!report.passed) continue;
    carriedReports.set(report.name, {
      ...report,
      confirmationRuns: report.confirmationRuns ?? 0,
      isCarriedForward: true,
    });
  }
  return carriedReports;
}
