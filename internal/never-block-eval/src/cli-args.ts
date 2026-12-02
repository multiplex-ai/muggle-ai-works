import { resolve } from "node:path";

import type { NeverBlockCliArgs } from "./types.js";

const KNOWN_FLAGS = new Set(["brain-dir", "case"]);

/**
 * Parse argv (without the node and script entries). `--brain-dir` falls back to
 * the `MUGGLE_BRAIN_DIR` env var.
 *
 * Output shape: `{ brainDir: "/abs/muggle-ai-brain", caseId: "P09-held-walkthrough-red" }`
 *
 * @throws On an unknown flag, a flag without a value, or no brain dir.
 */
export function parseNeverBlockCliArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): NeverBlockCliArgs {
  const values: Record<string, string> = {};
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    const flagName = argument.startsWith("--") ? argument.slice(2) : "";
    if (!KNOWN_FLAGS.has(flagName)) throw new Error(`unknown argument "${argument}" (usage: --brain-dir <dir> [--case <id>])`);
    const flagValue = argv[index + 1];
    if (flagValue === undefined || flagValue.startsWith("--")) throw new Error(`--${flagName} needs a value`);
    values[flagName] = flagValue;
    index++;
  }
  const brainDir = values["brain-dir"] ?? env.MUGGLE_BRAIN_DIR;
  if (!brainDir) throw new Error("pass --brain-dir <muggle-ai-brain checkout> or set MUGGLE_BRAIN_DIR");
  return { brainDir: resolve(brainDir), ...(values.case === undefined ? {} : { caseId: values.case }) };
}
