/** A Studio started as the leader of its own process group, stopped together with everything it started. */

import type { ChildProcess } from "node:child_process";

import type { IStoppableProcess } from "./execution-stop-types.js";
import { PROCESS_GROUP_KILL_GRACE_MS } from "./studio-process-group-constants.js";

function signalGroup(groupId: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(-groupId, signal);
    return true;
  } catch {
    // Every process in the group has already ended.
    return false;
  }
}

export function createStudioProcessGroup(child: ChildProcess): IStoppableProcess {
  return {
    get exitCode() {
      return child.exitCode;
    },
    get signalCode() {
      return child.signalCode;
    },
    kill: (signal = "SIGTERM") => {
      const groupId = child.pid;
      if (groupId === undefined || !signalGroup(groupId, signal)) {
        return false;
      }
      setTimeout(() => signalGroup(groupId, "SIGKILL"), PROCESS_GROUP_KILL_GRACE_MS);
      return true;
    },
  };
}
