import { join } from "path";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "../../service-isolation/guarded-fs.js";
import { CONTROL_PLANE_STATE_FILE } from "./constants.js";
import type { ControlPlaneStateFile } from "./types.js";

function stateFilePath(watchDir: string, fileName: string): string {
  return join(watchDir, fileName);
}

/**
 * Record the running control plane, so `muggle watch ui --stop` can reach it.
 * `fileName` lets another loopback page, such as the board, keep its own record.
 */
export function writeControlPlaneState(watchDir: string, state: ControlPlaneStateFile, fileName: string = CONTROL_PLANE_STATE_FILE): void {
  mkdirSync(watchDir, { recursive: true });
  writeFileSync(stateFilePath(watchDir, fileName), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

/** The running control plane's record, or undefined when none is recorded. */
export function readControlPlaneState(watchDir: string, fileName: string = CONTROL_PLANE_STATE_FILE): ControlPlaneStateFile | undefined {
  try {
    const parsed = JSON.parse(readFileSync(stateFilePath(watchDir, fileName), "utf-8")) as Partial<ControlPlaneStateFile>;
    if (typeof parsed.port !== "number" || typeof parsed.token !== "string" || typeof parsed.pid !== "number") return undefined;
    return { pid: parsed.pid, port: parsed.port, token: parsed.token, startedAt: String(parsed.startedAt ?? "") };
  } catch {
    return undefined;
  }
}

/** Remove the record when the control plane that wrote it stops. */
export function clearControlPlaneState(watchDir: string, pid: number, fileName: string = CONTROL_PLANE_STATE_FILE): void {
  if (readControlPlaneState(watchDir, fileName)?.pid !== pid) return;
  rmSync(stateFilePath(watchDir, fileName), { force: true });
}
