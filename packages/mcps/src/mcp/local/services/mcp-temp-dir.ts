import * as fs from "node:fs/promises";
import * as path from "node:path";

import { getConfig } from "../../../shared/config.js";

/**
 * The temp dir the MCP shares with Studio for a run's input, stop request and answers, created when missing.
 *
 * @returns `<dataDir>/temp`
 */
export async function ensureMcpTempDirAsync(): Promise<string> {
  const tempDir = path.join(getConfig().localQa.dataDir, "temp");
  await fs.mkdir(tempDir, { recursive: true });
  return tempDir;
}
