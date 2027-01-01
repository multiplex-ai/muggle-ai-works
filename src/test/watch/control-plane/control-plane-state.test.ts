import { rmSync, writeFileSync } from "fs";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import { browserOpenCommand } from "../../../watch/control-plane/browser-launcher.js";
import { CONTROL_PLANE_STATE_FILE } from "../../../watch/control-plane/constants.js";
import { clearControlPlaneState, readControlPlaneState, writeControlPlaneState } from "../../../watch/control-plane/control-plane-state.js";
import { makeTempDir } from "../fixtures.js";

const createdDirs: string[] = [];

afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("control plane state file", () => {
  it("records the running control plane and clears only its own record", () => {
    const watchDir = makeTempDir("control-plane-state");
    createdDirs.push(watchDir);
    expect(readControlPlaneState(watchDir)).toBeUndefined();
    const state = { pid: 4242, port: 51234, token: "t", startedAt: "2026-12-30T12:00:00.000Z" };
    writeControlPlaneState(watchDir, state);
    expect(readControlPlaneState(watchDir)).toEqual(state);
    clearControlPlaneState(watchDir, 1);
    expect(readControlPlaneState(watchDir)).toEqual(state);
    clearControlPlaneState(watchDir, 4242);
    expect(readControlPlaneState(watchDir)).toBeUndefined();
  });

  it("reads a malformed record as none", () => {
    const watchDir = makeTempDir("control-plane-state");
    createdDirs.push(watchDir);
    writeFileSync(join(watchDir, CONTROL_PLANE_STATE_FILE), JSON.stringify({ port: "x" }));
    expect(readControlPlaneState(watchDir)).toBeUndefined();
  });
});

describe("browserOpenCommand", () => {
  it("hands the address to the platform's default browser handler and nothing else", () => {
    const url = "http://127.0.0.1:4100/?token=t";
    expect(browserOpenCommand(url, "win32")).toEqual({ executable: "rundll32.exe", args: ["url.dll,FileProtocolHandler", url] });
    expect(browserOpenCommand(url, "darwin")).toEqual({ executable: "open", args: [url] });
    expect(browserOpenCommand(url, "linux")).toEqual({ executable: "xdg-open", args: [url] });
  });
});
