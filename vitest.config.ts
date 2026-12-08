import { defineConfig } from "vitest/config";
import { GMAIL_OS_KEYSTORE_DISABLED_VALUE, GMAIL_OS_KEYSTORE_ENV_VAR } from "./packages/mcps/src/shared/gmail/gmail-constants";
import { WATCH_QOS_LEDGER_DISABLED_VALUE, WATCH_QOS_LEDGER_ENV_VAR } from "./src/watch-qos/constants";

/** Ceiling for a single test or hook. Sized for the suites that spawn a TypeScript-compiling subprocess per assertion, not for the median test. */
export const SPAWN_HEAVY_TIMEOUT_MS = 30_000;

/**
 * Hook suites the wall clock decides, so they run alone under vitest.hook-runtime.config.ts: the runtime budget times
 * the hooks, and the NO_APP_LOGIC_CHANGE suite's verdict hangs on a git call finishing inside the hook's 600ms
 * child-process deadline. Beside ~150 other suites spawning at once, both measure process-start contention instead.
 */
export const WALL_CLOCK_HOOK_TESTS = [
  "src/test/guardrails/footprint/hook-runtime-budget.test.ts",
  "src/test/guardrails/no-app-logic-change-hook.test.ts",
];

/** Env every vitest run here sets; why is noted where the config below applies it. */
export const TEST_RUN_ENV = {
  MUGGLE_GUARDRAIL_GH_CALLS: "off",
  MUGGLE_STACK_SERVICE_STOPS: "off",
  MUGGLE_STACK_BACKEND_PROBE: "off",
  MUGGLE_PR_LOOKUP: "off",
  MUGGLE_NPM_COMMANDS: "off",
  [GMAIL_OS_KEYSTORE_ENV_VAR]: GMAIL_OS_KEYSTORE_DISABLED_VALUE,
  [WATCH_QOS_LEDGER_ENV_VAR]: WATCH_QOS_LEDGER_DISABLED_VALUE,
};

/** Global setup that creates the run's temp root and removes it when the run ends. */
export const RUN_TEMP_ROOT_GLOBAL_SETUP = "src/test/vitest-temp-root/globalSetup.ts";

/** Per-worker setup that points the temp-dir env vars at the run's temp root. */
export const RUN_TEMP_ROOT_SETUP_FILE = "src/test/vitest-temp-root/setupFile.ts";

/** Share of the cores a local run may use. CI keeps vitest's default. */
export const LOCAL_MAX_WORKERS = "25%";

/** Base a bare local run is scoped against: it runs only the tests affected by changes since this ref. */
export const LOCAL_CHANGED_BASE = "origin/master";

const isLocalRun = !process.env.CI;
// Only a bare `vitest run` is narrowed; any filter or flag the caller typed runs as given.
const isBareRun = process.argv.slice(2).every((argument) => argument === "run");
const isScopedToChanges = isLocalRun && isBareRun && process.env.MUGGLE_VITEST_FULL !== "1";

export default defineConfig({
  test: {
    // Watch never exits and orphans on Windows kill; opt-in only.
    watch: process.env.MUGGLE_VITEST_WATCH === "1",
    passWithNoTests: true,
    // A full suite at one worker per core starves the rest of a shared dev machine; full runs belong to CI.
    ...(isLocalRun ? { maxWorkers: LOCAL_MAX_WORKERS } : {}),
    ...(isScopedToChanges ? { changed: LOCAL_CHANGED_BASE } : {}),
    // Vitest defaults to 5s. Several suites here spawn `node --import tsx` per
    // assertion — hook-execution.test.ts alone does it 78 times, recompiling
    // TypeScript each call — and local-execution-lock.test.ts takes a real
    // 500ms lock. Under parallel load on Windows that tips over: three
    // different files have failed at 5058ms, 5262ms and 5718ms while passing
    // in isolation, including on unmodified master. Generous enough to absorb
    // spawn contention, short enough to still catch a genuine hang.
    testTimeout: SPAWN_HEAVY_TIMEOUT_MS,
    hookTimeout: SPAWN_HEAVY_TIMEOUT_MS,
    // Guardrail hooks call `gh` for real, and the hook-execution fixtures carry
    // live PR urls. Inherited by the subprocesses those tests spawn, so no test
    // run — here or on a contributor's authenticated machine — can reach a PR.
    // Ending a stack lease stops whatever listens on its ports, and the stack
    // suites claim real port numbers, so no run may stop a real process — nor
    // read a real dev server's backend executions off those ports.
    // The local E2E queues rank a checkout by its open pull request; no run
    // may be ordered by whatever PR the contributor's own branch has.
    // `muggle upgrade` runs `npm install -g`; no run may replace the machine's
    // own global install.
    // The Gmail cipher keeps its key in the OS credential store; no run may
    // read or write the machine's own.
    env: TEST_RUN_ENV,
    // Hundreds of fixtures mkdtemp under os.tmpdir() and never remove it, so
    // every run left thousands of directories in the real temp dir. One root
    // per run, removed at teardown, contains all of them.
    globalSetup: [RUN_TEMP_ROOT_GLOBAL_SETUP],
    setupFiles: [RUN_TEMP_ROOT_SETUP_FILE],
    // First entry is Vitest's default glob (kept so packages/** and internal/**
    // stay discovered); second makes the top-level test/ tree — tests mirror
    // their src/ path there — explicit.
    include: ["**/*.{test,spec}.?(c|m)[jt]s?(x)", "test/**/*.test.ts"],
    exclude: ['apps/**', '**/node_modules/**', '**/.claude/worktrees/**', ...WALL_CLOCK_HOOK_TESTS],
    coverage: {
      provider: "v8",
      all: true,
      include: ["src/**/*.ts"],
      exclude: [
        "src/**/*.test.ts",
        "src/test/**",
        // Pure re-export barrels and thin process bootstraps with no branchable logic.
        "src/index.ts",
        "src/cli/index.ts",
        "src/cli/main.ts",
        "src/server/index.ts",
        // Launcher I/O shell (backend probes, spawn, signal traps); its
        // decision logic lives in the covered sibling modules.
        "src/guard-run/cli.ts",
      ],
      reporter: ["text", "json-summary"],
      thresholds: {
        lines: 92,
        statements: 92,
        functions: 90,
        branches: 78,
      },
    },
  },
});
