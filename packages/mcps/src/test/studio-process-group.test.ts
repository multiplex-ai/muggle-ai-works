/** A real process tree, because the point is what the operating system does to Studio's children. */
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";

import { describe, expect, it, vi } from "vitest";

import { createStudioProcessGroup } from "../mcp/local/services/studio-process-group.js";

const LEADER_SCRIPT = `
const { spawn } = require("node:child_process");
const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "inherit" });
console.log(child.pid);
if (process.argv[1] === "leave") child.once("spawn", () => setTimeout(() => process.exit(0), 50));
else setInterval(() => {}, 1000);
`;

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const startLeader = async (behaviour: string): Promise<{ leader: ChildProcess; grandchildPid: number }> => {
  const leader = spawn(process.execPath, ["-e", LEADER_SCRIPT, behaviour], {
    detached: true,
    stdio: ["ignore", "pipe", "ignore"],
  });
  const [chunk] = (await once(leader.stdout!, "data")) as [Buffer];
  return { leader: leader, grandchildPid: Number(chunk.toString()) };
};

describe.skipIf(process.platform === "win32")("createStudioProcessGroup", () => {
  it("stops the leader and what it started", async () => {
    const { leader, grandchildPid } = await startLeader("stay");

    expect(createStudioProcessGroup(leader).kill("SIGTERM")).toBe(true);
    await once(leader, "close");

    // Ended, but listed until the system collects it.
    await vi.waitFor(() => expect(isRunning(grandchildPid)).toBe(false));
  });

  it("stops what a leader that has exited left running", async () => {
    const { leader, grandchildPid } = await startLeader("leave");
    await once(leader, "exit");
    expect(isRunning(grandchildPid)).toBe(true);

    createStudioProcessGroup(leader).kill("SIGTERM");
    await once(leader, "close");

    // Ended, but listed until the system collects it.
    await vi.waitFor(() => expect(isRunning(grandchildPid)).toBe(false));
  });

  it("reports that a finished group had nothing to stop", async () => {
    const leader = spawn(process.execPath, ["-e", ""], { detached: true, stdio: "ignore" });
    await once(leader, "close");

    expect(createStudioProcessGroup(leader).kill("SIGTERM")).toBe(false);
  });
});
