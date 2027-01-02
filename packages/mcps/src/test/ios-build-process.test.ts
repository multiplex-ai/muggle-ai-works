import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runIosBuildProcess, type IIosBuildProcessRequest } from "../shared/ios-build/index.js";

describe.skipIf(process.platform === "win32")("runIosBuildProcess", () => {
  let directory: string;
  const request = (command: string, timeoutMs = 20_000): IIosBuildProcessRequest => ({
    command: command,
    workingDirectory: directory,
    developerDirectory: "/Xcode/Developer",
    buildDirectory: path.join(directory, "build folder"),
    logFile: path.join(directory, "build.log"),
    timeoutMs: timeoutMs,
  });
  const readLog = (): string => fs.readFileSync(path.join(directory, "build.log"), "utf-8");

  beforeEach(() => {
    directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ios-build-process-")));
  });
  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it("runs in the app's folder with the Xcode pointer and build folder, logging both streams", async () => {
    const result = await runIosBuildProcess(request('pwd; echo "$DEVELOPER_DIR"; echo "$MUGGLE_IOS_BUILD_DIR" >&2; exit 3'));
    expect(result).toEqual({ exitCode: 3, isTimedOut: false, isCancelled: false });
    expect(readLog()).toBe(`${directory}\n/Xcode/Developer\n${path.join(directory, "build folder")}\n`);
  });

  it("stops everything the command started at the time limit", async () => {
    const result = await runIosBuildProcess(request("sh -c 'echo $$; exec sleep 60'; echo after", 500));
    expect(result).toEqual({ exitCode: null, isTimedOut: true, isCancelled: false });
    const childPid = Number(readLog().trim());
    await expect.poll(() => {
      try {
        process.kill(childPid, 0);
        return true;
      } catch {
        return false;
      }
    }).toBe(false);
  });

  it("stops when cancelled, before or during the build", async () => {
    const cancellation = new globalThis.AbortController();
    const running = runIosBuildProcess({ ...request("sleep 60"), cancellationSignal: cancellation.signal });
    setTimeout(() => cancellation.abort(), 100);
    expect(await running).toEqual({ exitCode: null, isTimedOut: false, isCancelled: true });
    expect(await runIosBuildProcess({ ...request("echo ran"), cancellationSignal: cancellation.signal })).toMatchObject({
      isCancelled: true,
    });
    expect(readLog()).toBe("");
  });

  it("reports a working folder that is gone as a failure, not a crash", async () => {
    const result = await runIosBuildProcess({ ...request("true"), workingDirectory: path.join(directory, "gone") });
    expect(result).toEqual({ exitCode: null, isTimedOut: false, isCancelled: false });
  });
});
