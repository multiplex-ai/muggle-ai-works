/**
 * Checks a muggle-ai-brain checkout's eval data against the harnesses that
 * read it, with no model call. Prints one line per problem and exits 1 on any.
 *
 * Usage:
 *   MUGGLE_BRAIN_DIR=<dir> tsx internal/eval-data-check/src/run.ts
 */

import * as path from "node:path";

import { resolveBrainDir } from "../../skill-gate-eval/src/brain-dir.js";
import { listBrainProblems } from "./inspect-brain.js";

const brainDir = path.resolve(resolveBrainDir());
const problems = listBrainProblems(brainDir);
for (const problem of problems) console.error(`[eval-data-check] ${problem}`);
console.log(problems.length === 0 ? `Eval data in ${brainDir} is valid.` : `${problems.length} problem(s) in ${brainDir}.`);
process.exitCode = problems.length === 0 ? 0 : 1;
