import { isExecutableAllowed, scrubChildEnvironment } from "../../service-isolation/child-process-policy.js";
import { ExecutableNotAllowedError } from "../../service-isolation/executable-not-allowed-error.js";
import type { ChildProcessPolicy } from "../../service-isolation/types.js";
import type { CommandRunner } from "../types.js";

/**
 * A runner that starts only allowlisted programs, each with the trimmed
 * environment and, unless the caller names its own working folder, from
 * inside the Muggle data dir.
 *
 * @param onRefused - Records a refused program before the runner throws.
 * @throws ExecutableNotAllowedError for a program outside the allowlist.
 */
export function createIsolatedCommandRunner(
  base: CommandRunner,
  policy: ChildProcessPolicy,
  env: NodeJS.ProcessEnv,
  onRefused: (executable: string) => void,
): CommandRunner {
  const childEnv = scrubChildEnvironment(env);
  return (executable, args, options) => {
    if (!isExecutableAllowed(executable, policy.executables)) {
      onRefused(executable);
      throw new ExecutableNotAllowedError(executable);
    }
    return base(executable, args, { ...options, cwd: options?.cwd ?? policy.defaultCwd, env: options?.env ?? childEnv });
  };
}
