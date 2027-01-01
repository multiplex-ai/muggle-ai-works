import { join } from "path";
import { LOCK_FILE_NAME } from "../../../packages/mcps/src/mcp/local/services/local-execution-lock-constants.js";
import type { ILockState } from "../../../packages/mcps/src/mcp/local/services/local-execution-lock-types.js";
import { GENERATION_FILE_PREFIX, GENERATION_FILE_SUFFIX } from "../../../packages/mcps/src/shared/service-stack/generation-store-constants.js";
import { STACK_LEDGER_DIR_NAME } from "../../../packages/mcps/src/shared/service-stack/service-stack-constants.js";
import type { IStackRecord } from "../../../packages/mcps/src/shared/service-stack/service-stack-types.js";
import { readdirSync, readFileSync } from "../../service-isolation/guarded-fs.js";
import type { LocalE2eSources } from "./types.js";

function readJson<T>(filePath: string): T | null {
  try {
    return JSON.parse(readFileSync(filePath, "utf-8")) as T;
  } catch {
    return null;
  }
}

// Every check-in commits a new generation and old ones are pruned, so a read
// can lose the race for the newest file; the next newest is then the truth.
function readNewestStackRecord(stackLedgerDir: string): IStackRecord | null {
  let fileNames: string[];
  try {
    fileNames = readdirSync(stackLedgerDir);
  } catch {
    return null;
  }
  const generationFiles = fileNames
    .filter((fileName) => fileName.startsWith(GENERATION_FILE_PREFIX) && fileName.endsWith(GENERATION_FILE_SUFFIX))
    .sort()
    .reverse();
  for (const fileName of generationFiles) {
    const record = readJson<IStackRecord>(join(stackLedgerDir, fileName));
    if (record !== null) return record;
  }
  return null;
}

/**
 * The run lock and the newest stack ledger generation, read from the Muggle
 * data dir without touching either: the monitor never writes them.
 */
export function readLocalE2eSources(muggleDataDir: string): LocalE2eSources {
  return {
    lockState: readJson<ILockState>(join(muggleDataDir, LOCK_FILE_NAME)),
    stackRecord: readNewestStackRecord(join(muggleDataDir, STACK_LEDGER_DIR_NAME)),
  };
}
