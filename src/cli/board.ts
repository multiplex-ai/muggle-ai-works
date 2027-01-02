import { BOARD_STATE_FILE_NAME } from "../board/constants.js";
import { boardFixtureDirOf, boardFixturePathsOf, seedBoardFixture } from "../board/fixture/fixture-home.js";
import { resolveBoardPaths } from "../board/paths.js";
import { openBoardWindow } from "../board/server/app-window.js";
import { startBoardServer, loadBoardPageFiles } from "../board/server/board-server.js";
import {
  BOARD_API_PREFIX,
  BOARD_COMPONENT_ROUTES,
  BOARD_DEFAULT_IDLE_TIMEOUT_MS,
  BOARD_FIXTURE_DEFAULT_PORT,
  BOARD_PAGE_DIR,
  BOARD_TOKEN_COOKIE_NAME,
  BOARD_TOKEN_HEADER_NAME,
} from "../board/server/constants.js";
import { createBoardService } from "../board/service/board-service.js";
import { describeBoardError } from "../board/board-error.js";
import { declareInLedger } from "../board/service/ledger-service.js";
import { BoardComponent, BoardMode, DeliverableKind, LedgerEntryKind, type DeclarationRequest } from "../board/types.js";
import { LOOPBACK_ADDRESS, MAX_PORT, MIN_SUPPLIED_PORT, MS_PER_MINUTE, SUPPLIED_TOKEN_PATTERN } from "../watch/control-plane/constants.js";
import { clearControlPlaneState, readControlPlaneState, writeControlPlaneState } from "../watch/control-plane/control-plane-state.js";
import type { RunningControlPlane } from "../watch/control-plane/types.js";
import { enumValueOf } from "../watch/field-parsers.js";
import { findShippedFile } from "../watch/service-installer.js";
import { DeclareKind, type BoardDeclareFlags, type BoardFlags } from "./board-types.js";

function failWith(message: string): void {
  process.stderr.write(`muggle board: ${message}\n`);
  process.exitCode = 1;
}

async function stopRunningBoard(boardDir: string): Promise<void> {
  const state = readControlPlaneState(boardDir, BOARD_STATE_FILE_NAME);
  if (state === undefined) {
    process.stdout.write("muggle board: none running\n");
    return;
  }
  try {
    const response = await fetch(`http://${LOOPBACK_ADDRESS}:${state.port}${BOARD_API_PREFIX}/shutdown`, {
      method: "POST",
      headers: { [BOARD_TOKEN_HEADER_NAME]: state.token, Cookie: `${BOARD_TOKEN_COOKIE_NAME}=${state.token}`, "Content-Type": "application/json" },
      body: "{}",
    });
    process.stdout.write(`muggle board: ${response.ok ? "stopped" : `refused stop (HTTP ${response.status})`}\n`);
  } catch {
    clearControlPlaneState(boardDir, state.pid, BOARD_STATE_FILE_NAME);
    process.stdout.write("muggle board: none running (cleared a stale record)\n");
  }
}

// Undefined means the flags are usable.
function flagsProblemOf(flags: BoardFlags): string | undefined {
  if (!flags.fixture && (flags.port !== undefined || flags.token !== undefined || flags.allowOpen)) return "--port, --token and --allow-open apply only with --fixture";
  if (flags.fixture && flags.open && !flags.allowOpen) return "--fixture opens no window; add --allow-open to let --open open its address";
  if (flags.token !== undefined && !SUPPLIED_TOKEN_PATTERN.test(flags.token)) return "--token takes at least 32 letters, digits, - or _";
  if (flags.view !== undefined && enumValueOf(BoardComponent, flags.view) === undefined) return "--view is list, graph, buckets or card";
  if (flags.view === BoardComponent.Card && flags.task === undefined) return "--view card needs --task <id>";
  if (flags.port === undefined) return undefined;
  const port = Number(flags.port);
  return Number.isInteger(port) && port >= MIN_SUPPLIED_PORT && port <= MAX_PORT ? undefined : `--port takes a whole number from ${MIN_SUPPLIED_PORT} to ${MAX_PORT}`;
}

/** The printed address opened on the component the flags name. */
export function componentUrlOf(baseUrl: string, view: BoardComponent, taskId: string | undefined): string {
  const url = new URL(baseUrl);
  url.pathname = Object.entries(BOARD_COMPONENT_ROUTES).find(([, component]) => component === view)?.[0] ?? "/";
  if (taskId !== undefined) url.searchParams.set("task", taskId);
  return url.toString();
}

/**
 * `muggle board` — serve the Workstream Board on a loopback port and print
 * its address. `--open` opens it in a compact app window (a browser tab with
 * `--browser-tab`). It reads sessions and slots and writes only the board's own
 * layout; it stops on Ctrl+C, `--stop`, or a few minutes after its last window
 * closes. `--fixture` serves a seeded sample home instead, labelled FIXTURE.
 */
export async function boardCommand(flags: BoardFlags): Promise<void> {
  const flagsProblem = flagsProblemOf(flags);
  if (flagsProblem !== undefined) return failWith(flagsProblem);
  const isFixture = flags.fixture === true;
  const fixtureDir = isFixture ? boardFixtureDirOf() : undefined;
  const paths = fixtureDir === undefined ? resolveBoardPaths() : boardFixturePathsOf(fixtureDir);
  if (flags.stop) return stopRunningBoard(paths.boardDir);
  const pageDir = findShippedFile(BOARD_PAGE_DIR);
  if (pageDir === null) return failWith("the board page is missing from this install");
  const idleMinutes = flags.idleMinutes === undefined ? undefined : Number(flags.idleMinutes);
  if (idleMinutes !== undefined && (!Number.isFinite(idleMinutes) || idleMinutes <= 0)) return failWith("--idle-minutes takes a positive number");
  const idleTimeoutMs = idleMinutes === undefined ? BOARD_DEFAULT_IDLE_TIMEOUT_MS : idleMinutes * MS_PER_MINUTE;
  const fixture = fixtureDir === undefined ? undefined : seedBoardFixture(fixtureDir);
  const mode = isFixture ? BoardMode.Fixture : BoardMode.Live;
  let running: RunningControlPlane;
  try {
    running = await startBoardServer({
      service: createBoardService({ paths: paths, mode: mode, now: Date.now }),
      mode: mode,
      pageFiles: loadBoardPageFiles(pageDir),
      idleTimeoutMs: idleTimeoutMs,
      ...(isFixture ? { port: flags.port === undefined ? BOARD_FIXTURE_DEFAULT_PORT : Number(flags.port) } : {}),
      ...(flags.token === undefined ? {} : { token: flags.token }),
      ...(fixture === undefined ? {} : { advanceFixture: fixture.advance }),
    });
  } catch (error) {
    return failWith(`could not listen: ${error instanceof Error ? error.message : String(error)}`);
  }
  writeControlPlaneState(paths.boardDir, { pid: process.pid, port: running.port, token: running.token, startedAt: new Date().toISOString() }, BOARD_STATE_FILE_NAME);
  const url = componentUrlOf(running.url, enumValueOf(BoardComponent, flags.view) ?? BoardComponent.List, flags.task);
  process.stdout.write(
    (fixtureDir === undefined ? `muggle board: ${url}\n` : `muggle board (FIXTURE, sample data in ${fixtureDir}; nothing real is read or changed): ${url}\n`) +
      `  loopback only; stops on Ctrl+C, \`muggle board${isFixture ? " --fixture" : ""} --stop\`, or ${Math.round(idleTimeoutMs / MS_PER_MINUTE)} minutes after its last window closes\n`,
  );
  if (flags.open) openBoardWindow(url, flags.browserTab === true);
  const stopOnSignal = (): void => void running.stop();
  process.once("SIGINT", stopOnSignal);
  process.once("SIGTERM", stopOnSignal);
  await running.closed;
  process.off("SIGINT", stopOnSignal);
  process.off("SIGTERM", stopOnSignal);
  clearControlPlaneState(paths.boardDir, process.pid, BOARD_STATE_FILE_NAME);
  process.stdout.write("muggle board: stopped\n");
}

/** The ledger request a `declare` kind and its flags make. */
export function declarationRequestOf(kind: DeclareKind, flags: BoardDeclareFlags): DeclarationRequest {
  const parentId = flags.parent === undefined ? undefined : flags.parent === "none" ? null : flags.parent;
  const shared = {
    ...(flags.task === undefined ? {} : { taskId: flags.task }),
    ...(parentId === undefined ? {} : { parentId: parentId }),
    ...(flags.session === undefined ? {} : { sessionId: flags.session }),
  };
  if (kind === DeclareKind.Task) return { kind: LedgerEntryKind.Task, ...shared, ...(flags.goal === undefined ? {} : { goal: flags.goal }) };
  if (kind === DeclareKind.Join) return { kind: LedgerEntryKind.Session, ...shared };
  if (kind === DeclareKind.Parent) return { kind: LedgerEntryKind.Parent, ...shared };
  const deliverableKind = kind === DeclareKind.Milestone ? DeliverableKind.Milestone : kind === DeclareKind.Spec ? DeliverableKind.Spec : DeliverableKind.PullRequest;
  return {
    kind: LedgerEntryKind.Deliverable,
    ...shared,
    deliverableKind: deliverableKind,
    ...(flags.title === undefined ? {} : { title: flags.title }),
    ...(flags.state === undefined ? {} : { state: flags.state }),
    ...(flags.url === undefined ? {} : { link: flags.url }),
  };
}

/**
 * `muggle board declare <kind>` — record a task, a milestone, spec or PR at
 * its latest state, a parent link, or a session joining a task, in the task's
 * ledger. Prints the task id, so `declare task` can be followed by the rest.
 */
export function boardDeclareCommand(kindArgument: string, flags: BoardDeclareFlags): void {
  const kind = enumValueOf(DeclareKind, kindArgument);
  if (kind === undefined) return failWith(`declare takes one of: ${Object.values(DeclareKind).join(", ")}`);
  const outcome = declareInLedger(resolveBoardPaths().ledgerDir, declarationRequestOf(kind, flags), new Date());
  if (outcome.error !== undefined) return failWith(describeBoardError(outcome.error));
  process.stdout.write(`muggle board: declared ${kind} on task ${outcome.taskId}\n`);
}
