import { homedir } from "os";
import { join } from "path";
import { getDataDir } from "../../packages/mcps/src/shared/data-dir.js";
import type { IsolationRootSources } from "../service-isolation/types.js";
import { watchPathsFor } from "../watch/paths.js";
import { BOARD_DIR_NAME, LAYOUT_FILE_NAME, LEDGER_DIR_NAME } from "./constants.js";
import type { BoardPaths } from "./types.js";

/** Where the board reads and writes under one home, honouring the agents' own home overrides as the watch does. */
export function boardPathsFor(sources: Pick<IsolationRootSources, "env" | "homeDir" | "muggleDataDir">): BoardPaths {
  const watchPaths = watchPathsFor(sources);
  const boardDir = join(sources.muggleDataDir, BOARD_DIR_NAME);
  return {
    claudeJobsDir: watchPaths.claudeJobsDir,
    claudeGlobalConfigFile: watchPaths.claudeGlobalConfigFile,
    codexSessionsDir: watchPaths.codexSessionsDir,
    slotsDir: watchPaths.slotsDir,
    boardDir: boardDir,
    ledgerDir: join(boardDir, LEDGER_DIR_NAME),
    layoutFile: join(boardDir, LAYOUT_FILE_NAME),
  };
}

/** Where the board reads and writes on this machine. */
export function resolveBoardPaths(env: NodeJS.ProcessEnv = process.env): BoardPaths {
  return boardPathsFor({ env: env, homeDir: homedir(), muggleDataDir: getDataDir() });
}
