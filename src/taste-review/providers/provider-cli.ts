/**
 * Runs `gh` or `glab` once and tells a rate limit from any other failure.
 */

import type { CommandRunner } from "../../watch/types.js";
import { RATE_LIMIT_PATTERN } from "../constants.js";
import { ProviderFailure, type ProviderCli } from "../types.js";

/** Provider calls run from `workingDirectory`, so no repository's own CLI configuration applies. */
export function createProviderCli(runCommand: CommandRunner, workingDirectory: string): ProviderCli {
  return ({ executable, args, timeoutMs }) => {
    const outcome = runCommand(executable, args, { cwd: workingDirectory, timeoutMs: timeoutMs, isStderrSeparated: true });
    if (!outcome) return { failure: ProviderFailure.Failed };
    if (outcome.exitCode !== 0) {
      const isRateLimited = RATE_LIMIT_PATTERN.test(`${outcome.stdout}\n${outcome.stderr ?? ""}`);
      return { failure: isRateLimited ? ProviderFailure.RateLimited : ProviderFailure.Failed };
    }
    try {
      return { value: JSON.parse(outcome.stdout) as unknown };
    } catch {
      return { failure: ProviderFailure.Failed };
    }
  };
}
