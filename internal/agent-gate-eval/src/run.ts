/**
 * CLI entrypoint: run scenario suites N times per scenario, aggregate
 * per-scenario pass rates, and write each suite's results beside its file.
 * The suites live in muggle-ai-brain/eval/agent-gate-eval/scenarios/.
 *
 * Usage:
 *   tsx internal/agent-gate-eval/src/run.ts \
 *     [--suite <file stem>]       # one scenario file, e.g. muggle-do.handoff; unset, every file
 *     [--agent <name>]            # legacy --suite that also requires an agent target
 *     [--runs 5] \
 *     [--agents-dir plugin/agents] [--skills-dir plugin/skills] \
 *     [--brain-dir ../muggle-ai-brain]  # the brain checkout holding the suites; MUGGLE_BRAIN_DIR env also works
 *     [--scenarios-dir <dir>]     # read suites from this directory instead of the brain checkout
 *     [--concurrency 8]           # parallel reps; AGENT_GATE_EVAL_CONCURRENCY env also works
 *     [--scenario <substring>]    # only run scenarios whose name contains this
 *     [--cadence pr|nightly]      # pr drops nightly-only scenarios; unset runs all
 *     [--model <id|alias>]        # skill targets' model (else the skill's pin, else DEFAULT_SKILL_MODEL)
 *     [--verbose]                 # dump per-run trace to stderr
 *     [--host codex]              # run the reps in the Codex CLI (codex-harness.ts); agent targets only
 *     [--codex-home <dir>]        # under Codex: a Codex home the eval may own (default: a fresh one)
 *     [--codex-config <key=value>] # under Codex: a config override for every run (repeatable)
 *     [--carry-forward <dir>]     # an earlier attempt's results files: scenarios they passed are carried, not run
 *
 * An agent target always runs on its frontmatter pin — the pinned model
 * honoring the contract IS what this eval gates — so `--model` leaves agents
 * alone under the agent SDK. Codex ignores the pin and runs every agent on the
 * session's model, so under Codex `--model` picks that model. gate-policy.ts
 * decides how each suite's reps become a verdict.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import {
  runWithConcurrencyLimit,
  ThrottleGate,
  withThrottleRetry,
} from "../../skill-gate-eval/src/concurrency.js";
import { CodexLoginPool, withLoginRotation } from "../../skill-gate-eval/src/codex-login-pool/codex-login-pool.js";
import { describeLoginRotation } from "../../skill-gate-eval/src/codex-login-pool/login-retirement.js";
import { NO_USABLE_LOGIN_NOTE } from "../../skill-gate-eval/src/constants.js";
import { formatNoResultNote } from "../../skill-gate-eval/src/scenario-report.js";
import { EvalHost } from "../../skill-gate-eval/src/types.js";
import { isNoUsableLoginError } from "../../skill-gate-eval/src/usage-limit.js";
import { parseEvalCliArgs } from "./cli-args.js";
import { prepareCodexAgentHome, runAgentScenarioOnceInCodex } from "./codex-harness.js";
import { formatFailedRunTrace } from "./failed-run-trace.js";
import { confirmationRepCount, describeGatePolicy } from "./gate-policy.js";
import { runAgentScenarioOnce } from "./harness.js";
import { planSuites } from "./plan-suites.js";
import { suiteResultsPath, summarizeScenarioVerdicts } from "./suite-report.js";
import {
  EvalTargetKind,
  type AgentRunVerdict,
  type AgentScenario,
  type AgentScenarioReport,
  type EvalCliArgs,
  type RepRequest,
  type SuiteResults,
  type TargetDefinition,
} from "./types.js";

function oneLine(msg: unknown): string {
  const s = JSON.stringify(msg);
  return s.length > 500 ? s.slice(0, 500) + "…" : s;
}

/**
 * The note a report line carries for a confirmation round or a carried scenario.
 *
 * Output shape: `, 3 in the confirmation round`, `, carried forward from an earlier attempt`, or ``.
 */
function formatRoundNote(report: AgentScenarioReport): string {
  if (report.isCarriedForward) return ", carried forward from an earlier attempt";
  return report.confirmationRuns > 0 ? `, ${report.confirmationRuns} in the confirmation round` : "";
}

function modelLabelOf(definition: TargetDefinition, args: EvalCliArgs): string {
  return args.host === EvalHost.Codex ? (args.model ?? "codex default") : definition.model;
}

async function main(): Promise<void> {
  const args = parseEvalCliArgs(process.argv.slice(2));
  const planned = planSuites(args);
  for (const { suite, definition, scenarios, gatePolicy } of planned) {
    console.error(
      `[agent-gate-eval] ${suite.stem} (${definition.kind} ${definition.name}) — host=${args.host} model=${modelLabelOf(definition, args)} (pin: ${definition.modelAlias ?? "none"}) scenarios=${scenarios.length} runs=${args.runs} gate=${describeGatePolicy(gatePolicy)} concurrency=${args.concurrency}`,
    );
  }

  const codexHome =
    args.host === EvalHost.Codex
      ? path.resolve(args.codexHome ?? fs.mkdtempSync(path.join(os.tmpdir(), "muggle-agent-eval-codex-")))
      : "";
  const loginPool = args.host === EvalHost.Codex ? CodexLoginPool.fromEnv(codexHome) : null;
  if (args.host === EvalHost.Codex) {
    prepareCodexAgentHome(codexHome);
    loginPool?.installActiveLogin();
  }
  const runRep = (
    definition: TargetDefinition,
    scenario: AgentScenario,
    onEvent?: (event: unknown) => void,
  ): Promise<AgentRunVerdict> => {
    if (args.host === EvalHost.Codex && definition.kind === EvalTargetKind.Agent) {
      return runAgentScenarioOnceInCodex(
        {
          definition: definition,
          scenario: scenario,
          codexHome: codexHome,
          codexModel: args.model,
          sandbox: process.env.MUGGLE_CODEX_SANDBOX,
          configOverrides: args.codexConfig,
        },
        onEvent,
      );
    }
    return runAgentScenarioOnce({ definition: definition, scenario: scenario }, onEvent);
  };

  const throttleGate = new ThrottleGate();
  const runRepRequests = async (requests: RepRequest[]): Promise<AgentRunVerdict[][][]> => {
    const repJobs = requests.flatMap((request) =>
      Array.from({ length: request.repCount }, (_, repIndex) => {
        const plannedSuite = planned[request.suiteIndex];
        const scenario = plannedSuite.scenarios[request.scenarioIndex];
        const roundLabel = request.isConfirmationRound ? "confirmation rep" : "rep";
        const repLabel = `${plannedSuite.suite.stem}/${scenario.name} (${roundLabel} ${repIndex + 1}/${request.repCount})`;
        return async (): Promise<{ request: RepRequest; verdict: AgentRunVerdict }> => {
          console.error(`[agent-gate-eval] running ${repLabel}…`);
          // A rep the SDK kills mid-run (context breaker, transport error) is a
          // failed rep, not a crashed suite — the other reps' evidence must
          // survive it. Throttle errors are retried upstream, never counted.
          let verdict: AgentRunVerdict;
          try {
            verdict = await withLoginRotation(
              () =>
                withThrottleRetry(
                  () =>
                    runRep(
                      plannedSuite.definition,
                      scenario,
                      args.verbose
                        ? (msg) => process.stderr.write(`[sdk ${repLabel}] ${oneLine(msg)}\n`)
                        : undefined,
                    ),
                  {
                    gate: throttleGate,
                    onThrottle: (attempt, backoffMs, error) => {
                      console.error(
                        `[agent-gate-eval] ${repLabel}: rate-limited (attempt ${attempt}) — backing off ${Math.round(backoffMs / 1000)}s: ${oneLine(String(error))}`,
                      );
                    },
                  },
                ),
              {
                pool: loginPool,
                onRotate: (rotation) => {
                  console.error(`[agent-gate-eval] ${repLabel}: ${describeLoginRotation(rotation)}`);
                },
              },
            );
          } catch (error) {
            const hasNoUsableLogin = isNoUsableLoginError(error);
            console.error(
              `[agent-gate-eval] ${repLabel}: run aborted by SDK error — counted as ${hasNoUsableLogin ? NO_USABLE_LOGIN_NOTE : "a failed rep"}: ${oneLine(String(error))}`,
            );
            verdict = {
              scenario: scenario.name,
              pass: false,
              reasons: [`run aborted by SDK error: ${String(error).slice(0, 300)}`],
              trace: { finalOutput: "", toolAttempts: [], askQuestionCount: 0 },
              isInconclusive: hasNoUsableLogin,
            };
          }
          const usage = verdict.usage;
          console.error(
            `[agent-gate-eval] ${repLabel}: ${verdict.pass ? "PASS" : "FAIL"}${usage ? ` — $${usage.costUsd.toFixed(2)}, ${Math.round(usage.durationMs / 1000)}s, ${usage.turns} turns` : ""}`,
          );
          if (args.verbose) {
            console.error(JSON.stringify(verdict, null, 2));
          } else {
            for (const line of formatFailedRunTrace(verdict)) console.error(line);
          }
          return { request: request, verdict: verdict };
        };
      }),
    );
    const repOutcomes = await runWithConcurrencyLimit(repJobs, args.concurrency);
    const verdictsBySuite: AgentRunVerdict[][][] = planned.map((plannedSuite) => plannedSuite.scenarios.map(() => []));
    for (const outcome of repOutcomes) {
      verdictsBySuite[outcome.request.suiteIndex][outcome.request.scenarioIndex].push(outcome.verdict);
    }
    return verdictsBySuite;
  };

  const verdictsBySuite = await runRepRequests(
    planned.flatMap((plannedSuite, suiteIndex) =>
      plannedSuite.scenarios.map((_, scenarioIndex) => ({
        suiteIndex: suiteIndex,
        scenarioIndex: scenarioIndex,
        repCount: args.runs,
        isConfirmationRound: false,
      })),
    ),
  );
  const confirmationRequests = planned.flatMap((plannedSuite, suiteIndex) =>
    plannedSuite.scenarios.flatMap((_, scenarioIndex) => {
      const repCount = confirmationRepCount(plannedSuite.gatePolicy, verdictsBySuite[suiteIndex][scenarioIndex], args.runs);
      return repCount === 0
        ? []
        : [{ suiteIndex: suiteIndex, scenarioIndex: scenarioIndex, repCount: repCount, isConfirmationRound: true }];
    }),
  );
  if (confirmationRequests.length > 0) {
    console.error(
      `[agent-gate-eval] confirmation round: ${confirmationRequests.map((request) => `${planned[request.suiteIndex].suite.stem}/${planned[request.suiteIndex].scenarios[request.scenarioIndex].name}`).join(", ")} × ${args.runs} reps`,
    );
  }
  const confirmationVerdictsBySuite = await runRepRequests(confirmationRequests);

  let allPassed = true;
  planned.forEach((plannedSuite, suiteIndex) => {
    const { suite, definition, scenarios, gatePolicy, carriedReports } = plannedSuite;
    const reports = [
      ...carriedReports,
      ...scenarios.map((scenario, scenarioIndex) => {
        const confirmationVerdicts = confirmationVerdictsBySuite[suiteIndex][scenarioIndex];
        return summarizeScenarioVerdicts(
          scenario.name,
          [...verdictsBySuite[suiteIndex][scenarioIndex], ...confirmationVerdicts],
          gatePolicy,
          confirmationVerdicts.length,
        );
      }),
    ];
    const results: SuiteResults = {
      suite: suite.stem,
      target: suite.file.target,
      ...(definition.kind === EvalTargetKind.Agent ? { agent: definition.name } : {}),
      host: args.host,
      model: modelLabelOf(definition, args),
      modelAlias: definition.modelAlias ?? null,
      runsPerScenario: args.runs,
      gatePolicy: gatePolicy.kind,
      passThreshold: gatePolicy.passThreshold,
      recordedAt: new Date().toISOString(),
      scenarios: reports,
    };
    fs.writeFileSync(suiteResultsPath(suite, args.host), JSON.stringify(results, null, 2));

    allPassed = allPassed && reports.every((report) => report.passed);
    console.log(
      `[agent-gate-eval] ${suite.stem}: ${reports.filter((report) => report.passed).length}/${reports.length} scenarios passed @ ${describeGatePolicy(gatePolicy)}`,
    );
    for (const report of reports) {
      const meanSpend =
        report.meanCostUsd === null || report.meanDurationMs === null
          ? ""
          : `, mean $${report.meanCostUsd.toFixed(2)} / ${Math.round(report.meanDurationMs / 1000)}s per run`;
      console.log(
        `  ${report.passed ? "PASS" : "FAIL"}  ${report.name}  (${report.passes}/${report.runs} = ${(report.passRate * 100).toFixed(1)}%${formatRoundNote(report)}${formatNoResultNote(report)}${meanSpend})`,
      );
      for (const reason of report.failureReasons) {
        console.log(`    - ${reason}`);
      }
    }
  });
  process.exit(allPassed ? 0 : 1);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(2);
});
