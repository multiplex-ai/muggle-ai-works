import { resolveIsolationRoots } from "../service-isolation/allowed-roots.js";
import { holdSession, releaseSession } from "../watch/capabilities/keep-down-list.js";
import { openInBrowser } from "../watch/control-plane/browser-launcher.js";
import {
  API_PREFIX,
  CONTROL_PLANE_PAGE_DIR,
  DEFAULT_IDLE_TIMEOUT_MS,
  LOOPBACK_ADDRESS,
  MAX_PORT,
  MIN_SUPPLIED_PORT,
  MS_PER_MINUTE,
  SUPPLIED_TOKEN_PATTERN,
  TOKEN_COOKIE_NAME,
  TOKEN_HEADER_NAME,
} from "../watch/control-plane/constants.js";
import { createDefaultControlPlaneDeps } from "../watch/control-plane/control-plane-deps.js";
import { loadPageFiles, startControlPlane } from "../watch/control-plane/control-plane-server.js";
import { clearControlPlaneState, readControlPlaneState, writeControlPlaneState } from "../watch/control-plane/control-plane-state.js";
import { createFixtureControlPlane } from "../watch/control-plane/fixture/fixture-control-plane.js";
import { fixtureDirOf, fixturePathsOf } from "../watch/control-plane/fixture/fixture-home.js";
import type { ControlPlaneDeps, RunningControlPlane } from "../watch/control-plane/types.js";
import { createDefaultWatchServiceInstallDeps, findInstalledScheduler } from "../watch/install-service.js";
import { buildIsolationAudit } from "../watch/isolation/isolation-audit.js";
import { runWithServiceGuard } from "../watch/isolation/isolation-runtime.js";
import { renderIsolationAudit } from "../watch/isolation/render-audit.js";
import { appendWatchEvents } from "../watch/ledger.js";
import { resolveWatchPaths } from "../watch/paths.js";
import { findShippedFile } from "../watch/service-installer.js";
import { WatchEventKind, WatchEventSource } from "../watch/types.js";
import type { WatchAuditFlags, WatchUiFlags } from "./watch-types.js";

function failWith(message: string): void {
  process.stderr.write(`muggle watch: ${message}\n`);
  process.exitCode = 1;
}

/** `muggle watch hold <session>` — keep a session down: no capability restarts it until it is released. */
export function watchHoldCommand(sessionRef: string): void {
  const paths = resolveWatchPaths();
  try {
    const isAdded = runWithServiceGuard(
      paths,
      process.platform,
      () => {
        const added = holdSession(paths.watchDir, sessionRef, WatchEventSource.Cli, new Date());
        if (added) {
          appendWatchEvents(paths.watchDir, [
            { at: new Date().toISOString(), kind: WatchEventKind.SessionHeld, subject: `session ${sessionRef}`, message: "kept down", source: WatchEventSource.Cli },
          ]);
        }
        return added;
      },
      WatchEventSource.Cli,
    );
    process.stdout.write(`muggle watch: ${sessionRef} ${isAdded ? "is kept down" : "was kept down already"}\n`);
  } catch (error) {
    failWith(error instanceof Error ? error.message : String(error));
  }
}

/** `muggle watch release <session>` — take a session off the keep-down list. */
export function watchReleaseCommand(sessionRef: string): void {
  const paths = resolveWatchPaths();
  const isReleased = runWithServiceGuard(
    paths,
    process.platform,
    () => {
      const released = releaseSession(paths.watchDir, sessionRef);
      if (released) {
        appendWatchEvents(paths.watchDir, [
          { at: new Date().toISOString(), kind: WatchEventKind.SessionReleased, subject: `session ${sessionRef}`, message: "released", source: WatchEventSource.Cli },
        ]);
      }
      return released;
    },
    WatchEventSource.Cli,
  );
  process.stdout.write(`muggle watch: ${sessionRef} ${isReleased ? "released" : "was not kept down"}\n`);
}

/** `muggle watch audit` — the roots, programs and environment the service may use, how each layer is enforced, and its last refusals. */
export function watchAuditCommand(flags: WatchAuditFlags): void {
  const paths = resolveWatchPaths();
  const audit = buildIsolationAudit(process.platform, findInstalledScheduler(createDefaultWatchServiceInstallDeps()), resolveIsolationRoots(), paths.watchDir);
  process.stdout.write(flags.json ? `${JSON.stringify(audit, null, 2)}\n` : renderIsolationAudit(audit));
}

async function stopRunningControlPlane(watchDir: string): Promise<void> {
  const state = readControlPlaneState(watchDir);
  if (state === undefined) {
    process.stdout.write("muggle watch ui: none running\n");
    return;
  }
  try {
    const response = await fetch(`http://${LOOPBACK_ADDRESS}:${state.port}${API_PREFIX}/shutdown`, {
      method: "POST",
      headers: { [TOKEN_HEADER_NAME]: state.token, Cookie: `${TOKEN_COOKIE_NAME}=${state.token}`, "Content-Type": "application/json" },
      body: "{}",
    });
    process.stdout.write(`muggle watch ui: ${response.ok ? "stopped" : `refused stop (HTTP ${response.status})`}\n`);
  } catch {
    clearControlPlaneState(watchDir, state.pid);
    process.stdout.write("muggle watch ui: none running (cleared a stale record)\n");
  }
}

// Refuses the flag combinations fixture mode does not take; undefined means the flags are usable.
function uiFlagsProblemOf(flags: WatchUiFlags): string | undefined {
  if (!flags.fixture && (flags.port !== undefined || flags.token !== undefined || flags.allowOpen)) return "--port, --token and --allow-open apply only with --fixture";
  if (flags.fixture && flags.open && !flags.allowOpen) return "--fixture opens no browser; add --allow-open to let --open open its address";
  if (flags.token !== undefined && !SUPPLIED_TOKEN_PATTERN.test(flags.token)) return "--token takes at least 32 letters, digits, - or _";
  if (flags.port === undefined) return undefined;
  const port = Number(flags.port);
  return Number.isInteger(port) && port >= MIN_SUPPLIED_PORT && port <= MAX_PORT ? undefined : `--port takes a whole number from ${MIN_SUPPLIED_PORT} to ${MAX_PORT}`;
}

/**
 * `muggle watch ui` — serve the control plane on a loopback port and print its
 * address once. Nothing opens unless `--open` is passed; Ctrl+C, `--stop`,
 * the page's stop button, or 30 idle minutes end it. `--fixture` serves the
 * same page and API over sample data in a temp folder, labelled FIXTURE,
 * and never reads or changes the real service, sessions or preferences.
 */
export async function watchUiCommand(flags: WatchUiFlags): Promise<void> {
  const flagsProblem = uiFlagsProblemOf(flags);
  if (flagsProblem !== undefined) return failWith(flagsProblem);
  const isFixture = flags.fixture === true;
  // Fixture mode names its own folder and never resolves the real one.
  const fixtureDir = isFixture ? fixtureDirOf() : undefined;
  const watchDir = fixtureDir === undefined ? resolveWatchPaths().watchDir : fixturePathsOf(fixtureDir).watchDir;
  if (flags.stop) return stopRunningControlPlane(watchDir);
  const pageDir = findShippedFile(CONTROL_PLANE_PAGE_DIR);
  if (pageDir === null) return failWith("the control plane page is missing from this install");
  const idleMinutes = flags.idleMinutes === undefined ? undefined : Number(flags.idleMinutes);
  if (idleMinutes !== undefined && (!Number.isFinite(idleMinutes) || idleMinutes <= 0)) return failWith("--idle-minutes takes a positive number");
  const idleTimeoutMs = idleMinutes === undefined ? DEFAULT_IDLE_TIMEOUT_MS : idleMinutes * MS_PER_MINUTE;
  let deps: ControlPlaneDeps;
  try {
    deps = isFixture ? createFixtureControlPlane().deps : createDefaultControlPlaneDeps();
  } catch (error) {
    return failWith(error instanceof Error ? error.message : String(error));
  }
  let running: RunningControlPlane;
  try {
    running = await startControlPlane({
      deps: deps,
      pageFiles: loadPageFiles(pageDir),
      idleTimeoutMs: idleTimeoutMs,
      ...(flags.port === undefined ? {} : { port: Number(flags.port) }),
      ...(flags.token === undefined ? {} : { token: flags.token }),
    });
  } catch (error) {
    return failWith(`could not listen: ${error instanceof Error ? error.message : String(error)}`);
  }
  writeControlPlaneState(watchDir, { pid: process.pid, port: running.port, token: running.token, startedAt: new Date().toISOString() });
  process.stdout.write(
    (fixtureDir === undefined ? `muggle watch ui: ${running.url}\n` : `muggle watch ui (FIXTURE, sample data in ${fixtureDir}; nothing real is read or changed): ${running.url}\n`) +
      `  loopback only; stops on Ctrl+C, \`muggle watch ui${isFixture ? " --fixture" : ""} --stop\`, or after ${Math.round(idleTimeoutMs / MS_PER_MINUTE)} idle minutes\n`,
  );
  if (flags.open) openInBrowser(running.url);
  const stopOnSignal = (): void => void running.stop();
  process.once("SIGINT", stopOnSignal);
  process.once("SIGTERM", stopOnSignal);
  await running.closed;
  process.off("SIGINT", stopOnSignal);
  process.off("SIGTERM", stopOnSignal);
  clearControlPlaneState(watchDir, process.pid);
  process.stdout.write("muggle watch ui: stopped\n");
}
