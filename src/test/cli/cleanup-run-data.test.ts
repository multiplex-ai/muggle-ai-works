import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

vi.mock("../../../packages/mcps/src/index.js", () => ({
  getLogger: vi.fn(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() })),
}));

import { measureDirectory } from "../../cli/cleanup-disk-usage.js";
import {
  listExpiredRunFolders,
  parseRunDataRetentionDays,
  parseRunFolderStartedAtMs,
} from "../../cli/cleanup-run-data.js";

describe("parseRunFolderStartedAtMs", () => {
  it("reads the session start back from Studio's folder name", () => {
    expect(parseRunFolderStartedAtMs("2026-12-19T06-27-55.336Z")).toBe(Date.parse("2026-12-19T06:27:55.336Z"));
  });

  it("returns null for entries that are not run folders", () => {
    expect(parseRunFolderStartedAtMs("remote_artifacts")).toBeNull();
    expect(parseRunFolderStartedAtMs("2026-12-19T06:27:55.336Z")).toBeNull();
    expect(parseRunFolderStartedAtMs("2026-13-45T06-27-55.336Z")).toBeNull();
  });
});

describe("parseRunDataRetentionDays", () => {
  it("accepts whole days from the minimum up", () => {
    expect(parseRunDataRetentionDays("1")).toBe(1);
    expect(parseRunDataRetentionDays(" 30 ")).toBe(30);
  });

  it("rejects zero, fractions, negatives and words", () => {
    for (const invalidText of ["0", "1.5", "-3", "seven", ""]) {
      expect(parseRunDataRetentionDays(invalidText)).toBeNull();
    }
  });
});

describe("listExpiredRunFolders / measureDirectory", () => {
  let installPath: string;
  const nowMs = Date.parse("2026-12-19T12:00:00.000Z");
  const cutoffMs = nowMs - 7 * 24 * 60 * 60 * 1000;

  beforeEach(() => {
    installPath = mkdtempSync(join(tmpdir(), "mgl-run-data-"));
  });

  afterEach(() => {
    rmSync(installPath, { recursive: true, force: true });
  });

  function makeRunFolder(folderName: string, lastWriteIso: string): void {
    const runFolderPath = join(installPath, "user_data", "runtime", folderName);
    mkdirSync(join(runFolderPath, "screenshot"), { recursive: true });
    writeFileSync(join(runFolderPath, "screenshot", "step.jpg"), Buffer.alloc(64));
    const lastWrite = new Date(lastWriteIso);
    for (const entryPath of [join(runFolderPath, "screenshot", "step.jpg"), join(runFolderPath, "screenshot"), runFolderPath]) {
      utimesSync(entryPath, lastWrite, lastWrite);
    }
  }

  it("lists only run folders started and last written before the cutoff, oldest first", () => {
    makeRunFolder("2026-12-01T10-00-00.000Z", "2026-12-01T10:05:00.000Z");
    makeRunFolder("2026-11-20T10-00-00.000Z", "2026-11-20T10:05:00.000Z");
    makeRunFolder("2026-12-02T10-00-00.000Z", "2026-12-18T10:00:00.000Z");
    makeRunFolder("2026-12-18T10-00-00.000Z", "2026-12-18T10:05:00.000Z");
    mkdirSync(join(installPath, "user_data", "runtime", "remote_artifacts"), { recursive: true });

    const expiredRunFolders = listExpiredRunFolders(installPath, cutoffMs);

    expect(expiredRunFolders.map((runFolder) => runFolder.folderName)).toEqual([
      "2026-11-20T10-00-00.000Z",
      "2026-12-01T10-00-00.000Z",
    ]);
    expect(expiredRunFolders[0].sizeBytes).toBe(64);
  });

  it("lists nothing when the install has no run data", () => {
    expect(listExpiredRunFolders(installPath, cutoffMs)).toEqual([]);
  });

  it("measures a tree without the excluded subdirectory", () => {
    writeFileSync(join(installPath, "app.bin"), Buffer.alloc(100));
    makeRunFolder("2026-12-01T10-00-00.000Z", "2026-12-01T10:05:00.000Z");

    expect(measureDirectory(installPath).sizeBytes).toBe(164);
    expect(measureDirectory(installPath, join(installPath, "user_data", "runtime")).sizeBytes).toBe(100);
  });
});
