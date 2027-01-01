import { resolveIsolationRoots } from "../../service-isolation/allowed-roots.js";
import { SERVICE_EXECUTABLE_ALLOWLIST } from "../../service-isolation/constants.js";
import { withPathGuard } from "../../service-isolation/path-guard.js";
import type { ActivePathGuard, ChildProcessPolicy, IsolationRoot } from "../../service-isolation/types.js";
import { appendWatchEvents } from "../ledger.js";
import { WatchEventKind, WatchEventSource, type CommandRunner, type WatchPaths } from "../types.js";
import { createIsolatedCommandRunner } from "./isolated-command-runner.js";

/** A guard over `roots` that records each refusal in the watch ledger before the access throws. */
export function createServicePathGuard(
  watchDir: string,
  roots: IsolationRoot[],
  platform: NodeJS.Platform,
  source: WatchEventSource = WatchEventSource.Tick,
): ActivePathGuard {
  return {
    roots: roots,
    platform: platform,
    onRefusal: (refusal) =>
      appendWatchEvents(watchDir, [
        {
          at: refusal.at,
          kind: WatchEventKind.GuardRefused,
          subject: refusal.requestedPath,
          message: `${refusal.access} refused: ${refusal.reason} (resolves to ${refusal.resolvedPath})`,
          source: source,
        },
      ]),
  };
}

/** The child-process rules the service runs under: the program allowlist, started from the Muggle data dir. */
export function serviceChildProcessPolicy(paths: WatchPaths): ChildProcessPolicy {
  return { executables: SERVICE_EXECUTABLE_ALLOWLIST, defaultCwd: paths.muggleDataDir };
}

/** A runner held to the service's program allowlist and trimmed environment, logging each refused program. */
export function createServiceCommandRunner(
  base: CommandRunner,
  paths: WatchPaths,
  env: NodeJS.ProcessEnv,
  source: WatchEventSource = WatchEventSource.Tick,
): CommandRunner {
  return createIsolatedCommandRunner(base, serviceChildProcessPolicy(paths), env, (executable) =>
    appendWatchEvents(paths.watchDir, [
      {
        at: new Date().toISOString(),
        kind: WatchEventKind.ExecutableRefused,
        subject: executable,
        message: "not on the service's program allowlist",
        source: source,
      },
    ]),
  );
}

/**
 * Run `run` with the path guard enforcing the service's roots, so every
 * guarded file call in it outside them is refused and logged.
 */
export function runWithServiceGuard<T>(
  paths: WatchPaths,
  platform: NodeJS.Platform,
  run: () => T,
  source: WatchEventSource = WatchEventSource.Tick,
  roots: IsolationRoot[] = resolveIsolationRoots(),
): T {
  return withPathGuard(createServicePathGuard(paths.watchDir, roots, platform, source), run);
}
