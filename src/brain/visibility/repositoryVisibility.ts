import { mkdirSync, readFileSync } from "fs";
import { join } from "path";
import { getDataDir } from "../../../packages/mcps/src/shared/data-dir.js";
import { boundedChildTimeoutMs } from "../../hook-budget/childProcessBudget.js";
import { defaultCommandRunner } from "../../watch/command-runner.js";
import { writeJsonAtomically } from "../setting/writeJsonAtomically.js";
import {
  GITHUB_HOST,
  GITLAB_HOST,
  REPOSITORY_SEGMENT,
  VISIBILITY_LOOKUP_TIMEOUT_MS,
  VISIBILITY_MEMORY_FILE_NAME,
  VISIBILITY_MEMORY_MS,
} from "./constants.js";
import { RepositoryVisibility, type RememberedVisibility, type VisibilityDeps, type VisibilityQuery } from "./types.js";

/** Whether the host said this repository is not public; unknown is false. */
export function isKnownNotPublic(
  visibility: RepositoryVisibility,
): visibility is RepositoryVisibility.Private | RepositoryVisibility.Internal {
  return visibility === RepositoryVisibility.Private || visibility === RepositoryVisibility.Internal;
}

const toVisibility = (answer: unknown): RepositoryVisibility =>
  Object.values(RepositoryVisibility).find((visibility) => visibility === answer) ?? RepositoryVisibility.Unknown;

function buildQuery(repositoryKey: string): VisibilityQuery | undefined {
  const [host, ...segments] = repositoryKey.split("/");
  if (segments.length < 2 || !segments.every((segment) => REPOSITORY_SEGMENT.test(segment))) return undefined;
  if (host === GITHUB_HOST && segments.length === 2) {
    return {
      executable: "gh",
      args: ["api", "--hostname", host, `repos/${segments.join("/")}`, "--jq", ".visibility"],
      readAnswer: (stdout) => stdout.trim(),
    };
  }
  if (host === GITLAB_HOST) {
    return {
      executable: "glab",
      args: ["api", "--hostname", host, `projects/${encodeURIComponent(segments.join("/"))}`],
      readAnswer: (stdout) => (JSON.parse(stdout) as { visibility?: unknown } | null)?.visibility,
    };
  }
  return undefined;
}

function askHost(query: VisibilityQuery, deps: VisibilityDeps): RepositoryVisibility {
  const timeoutMs = boundedChildTimeoutMs(VISIBILITY_LOOKUP_TIMEOUT_MS);
  if (timeoutMs === null) return RepositoryVisibility.Unknown;
  try {
    mkdirSync(deps.dataDir, { recursive: true });
    // Run from the Muggle home directory, so no repository's own CLI configuration applies.
    const outcome = deps.runCommand(query.executable, query.args, { cwd: deps.dataDir, timeoutMs: timeoutMs });
    return outcome?.exitCode === 0 ? toVisibility(query.readAnswer(outcome.stdout)) : RepositoryVisibility.Unknown;
  } catch {
    return RepositoryVisibility.Unknown;
  }
}

function readMemory(memoryPath: string, nowMs: number): Record<string, RememberedVisibility> {
  let entries: [string, unknown][];
  try {
    entries = Object.entries((JSON.parse(readFileSync(memoryPath, "utf8")) as Record<string, unknown> | null) ?? {});
  } catch {
    return {};
  }
  return Object.fromEntries(
    entries.flatMap(([repositoryKey, candidate]) => {
      const entry = candidate as { visibility?: unknown; checkedAtMs?: unknown } | null;
      const visibility = toVisibility(entry?.visibility);
      if (!isKnownNotPublic(visibility) || typeof entry?.checkedAtMs !== "number") return [];
      const ageMs = nowMs - entry.checkedAtMs;
      return ageMs >= 0 && ageMs < VISIBILITY_MEMORY_MS ? [[repositoryKey, { visibility: visibility, checkedAtMs: entry.checkedAtMs }]] : [];
    }),
  );
}

/** The real machine's edges. */
export function createDefaultVisibilityDeps(): VisibilityDeps {
  return { dataDir: getDataDir(), nowMs: Date.now, runCommand: defaultCommandRunner };
}

/** Who can see the repository a key names; every kind of failure is {@link RepositoryVisibility.Unknown}. */
export function lookUpVisibility(repositoryKey: string, deps: VisibilityDeps = createDefaultVisibilityDeps()): RepositoryVisibility {
  const query = buildQuery(repositoryKey);
  if (!query) return RepositoryVisibility.Unknown;
  const memoryPath = join(deps.dataDir, VISIBILITY_MEMORY_FILE_NAME);
  const memory = readMemory(memoryPath, deps.nowMs());
  const remembered = memory[repositoryKey];
  if (remembered) return remembered.visibility;
  const visibility = askHost(query, deps);
  // Public is not remembered: a brain made private must be protected at once.
  if (isKnownNotPublic(visibility)) {
    try {
      writeJsonAtomically(memoryPath, { ...memory, [repositoryKey]: { visibility: visibility, checkedAtMs: deps.nowMs() } });
    } catch {
      // Remembering only saves a lookup.
    }
  }
  return visibility;
}
