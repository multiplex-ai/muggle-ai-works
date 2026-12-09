import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { replaceFileSync } from "../../guardrails/store/atomicReplace.js";
import { HeldFileReplaceError } from "../../guardrails/store/types.js";

const renameSyncMock = vi.hoisted(() => vi.fn());

vi.mock("fs", async (importOriginal) => {
  const actualFs = await importOriginal<typeof import("fs")>();
  return { ...actualFs, renameSync: renameSyncMock };
});

const errnoError = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code: code });

const actualPlatform = process.platform;
const setPlatform = (platform: NodeJS.Platform): void => {
  Object.defineProperty(process, "platform", { value: platform });
};

describe("replaceFileSync", () => {
  let stagingPath: string;
  let targetPath: string;

  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), "gr-atomic-replace-"));
    stagingPath = join(dir, "state.json.1.tmp");
    targetPath = join(dir, "state.json");
    writeFileSync(stagingPath, "{}");
    renameSyncMock.mockReset();
    setPlatform("win32");
  });

  afterEach(() => {
    setPlatform(actualPlatform);
  });

  it("commits once Windows stops refusing the held target", () => {
    renameSyncMock
      .mockImplementationOnce(() => {
        throw errnoError("EPERM");
      })
      .mockImplementationOnce(() => {
        throw errnoError("EBUSY");
      })
      .mockImplementationOnce(() => undefined);
    replaceFileSync(stagingPath, targetPath);
    expect(renameSyncMock).toHaveBeenCalledTimes(3);
  });

  it("throws HeldFileReplaceError and removes the staging file when the target stays held", () => {
    renameSyncMock.mockImplementation(() => {
      throw errnoError("EPERM");
    });
    expect(() => replaceFileSync(stagingPath, targetPath)).toThrow(HeldFileReplaceError);
    expect(renameSyncMock.mock.calls.length).toBeGreaterThan(1);
    expect(existsSync(stagingPath)).toBe(false);
  });

  it("throws a failure that is not a held file at once", () => {
    renameSyncMock.mockImplementation(() => {
      throw errnoError("ENOENT");
    });
    expect(() => replaceFileSync(stagingPath, targetPath)).toThrow("ENOENT");
    expect(renameSyncMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry a refused rename off Windows", () => {
    setPlatform("linux");
    renameSyncMock.mockImplementation(() => {
      throw errnoError("EPERM");
    });
    expect(() => replaceFileSync(stagingPath, targetPath)).toThrow("EPERM");
    expect(renameSyncMock).toHaveBeenCalledTimes(1);
  });
});
