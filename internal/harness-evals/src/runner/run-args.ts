import path from "node:path";
import { fileURLToPath } from "node:url";

import { MUGGLE_CLI_RELATIVE_SEGMENTS } from "../install/constants.js";
import type { IHarnessRunArgs, IHarnessRunArgsSpec } from "./types.js";

/**
 * A harness eval entry point's arguments: `--hosts <id...>` or `--plan <plan.json>`, `--report <file>`,
 * `--require-harness-cli`, and `--reps <n>` where the spec takes it.
 * @throws On an unknown flag, a bad `--reps`, or neither hosts nor a plan.
 */
export function parseHarnessRunArgs (argv: readonly string[], spec: IHarnessRunArgsSpec): IHarnessRunArgs {
  const parsedArgs: IHarnessRunArgs = {
    hostIds: [],
    reportPath: spec.defaultReportPath,
    isHarnessCliRequired: false,
    ...(spec.defaultReps === undefined ? {} : { reps: spec.defaultReps }),
  };
  for (let argIndex = 0; argIndex < argv.length; argIndex += 1) {
    const flag = argv[argIndex];
    if (flag === "--hosts") {
      while (argv[argIndex + 1] !== undefined && !argv[argIndex + 1].startsWith("--")) parsedArgs.hostIds.push(argv[++argIndex]);
    } else if (flag === "--plan") {
      parsedArgs.planPath = argv[++argIndex];
    } else if (flag === "--report") {
      parsedArgs.reportPath = argv[++argIndex];
    } else if (flag === "--require-harness-cli") {
      parsedArgs.isHarnessCliRequired = true;
    } else if (flag === "--reps" && spec.defaultReps !== undefined) {
      const reps = Number(argv[++argIndex]);
      if (!Number.isInteger(reps) || reps < 1) throw new Error(`--reps takes a positive integer. ${spec.usage}`);
      parsedArgs.reps = reps;
    } else {
      throw new Error(`Unknown argument "${flag}". ${spec.usage}`);
    }
  }
  if (parsedArgs.hostIds.length === 0 && !parsedArgs.planPath) throw new Error(spec.usage);
  return parsedArgs;
}

/** Absolute path of the built `bin/muggle.js` of the repository this eval package lives in. */
export function resolveBuiltMuggleCliPath (): string {
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
  return path.join(repositoryRoot, ...MUGGLE_CLI_RELATIVE_SEGMENTS);
}
