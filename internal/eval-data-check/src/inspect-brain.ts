import { inspectAgentSuites } from "./agent-suites.js";
import { inspectNeverBlockCases, inspectTasteSuites } from "./case-files.js";
import { inspectGateSuites } from "./gate-suites.js";
import { inspectRoutingQueries } from "./routing-queries.js";
import { listLoadProblems } from "./suite-files.js";
import type { EvalFamily } from "./types.js";

const evalFamilies: EvalFamily[] = [
  { name: "agent-gate-eval", inspect: inspectAgentSuites },
  { name: "skill-gate-eval", inspect: inspectGateSuites },
  { name: "skill-routing-eval", inspect: inspectRoutingQueries },
  { name: "never-block-eval", inspect: inspectNeverBlockCases },
  { name: "taste-check-eval", inspect: inspectTasteSuites },
];

/**
 * Every problem in a brain checkout's eval data. A family whose data is missing is a problem, never a pass.
 *
 * Output shape: `["skill-routing-eval: \"log me in\" repeats"]`
 */
export function listBrainProblems(brainDir: string): string[] {
  return evalFamilies.flatMap((family) => {
    let problems: string[] = [];
    const loadProblems = listLoadProblems(() => {
      problems = family.inspect(brainDir);
    });
    return [...problems, ...loadProblems].map((problem) => `${family.name}: ${problem}`);
  });
}
