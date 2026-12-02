import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { platform, tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  buildWindowsPowerShellEnv,
  buildZipExtractCommand,
  extractZipArchive,
} from "../../../scripts/zip-archive-extract.mjs";

const SIGNED_RELEASE_FIXTURE_PATH = resolve(__dirname, "../../../test/fixtures/release-integrity/signed-release.json");

const SHADOW_ARCHIVE_MODULE_SOURCE =
  "function Expand-Archive { param($Path, $LiteralPath, $DestinationPath, [switch]$Force) " +
  "Write-Error 'Cannot find an overload for \"ExtractToDirectory\" and the argument count: \"3\".' }";

describe("zip archive extraction", () => {
  const createdDirs: string[] = [];
  const originalPowerShellModulePath = process.env.PSModulePath;

  afterEach(() => {
    if (originalPowerShellModulePath === undefined) {
      delete process.env.PSModulePath;
    } else {
      process.env.PSModulePath = originalPowerShellModulePath;
    }
    for (const createdDir of createdDirs.splice(0)) {
      rmSync(createdDir, { recursive: true, force: true });
    }
  });

  it("drops the inherited module search path, in any letter case, and keeps the rest", () => {
    const windowsPowerShellEnv = buildWindowsPowerShellEnv({
      PSModulePath: "C:\\program files\\powershell\\7\\Modules",
      PSMODULEPATH: "C:\\Modules",
      Path: "C:\\Windows\\System32",
    });

    expect(windowsPowerShellEnv).toEqual({ Path: "C:\\Windows\\System32" });
  });

  it("makes a Windows extraction error fail the command and quotes paths literally", () => {
    const { program, args } = buildZipExtractCommand({
      zipPath: "C:\\Users\\o'neil\\studio.zip",
      destDir: "C:\\Users\\o'neil\\stage",
      platformName: "win32",
    });

    expect(program).toBe("powershell");
    expect(args.slice(0, 3)).toEqual(["-NoProfile", "-NonInteractive", "-Command"]);
    expect(args[3]).toBe(
      "$ErrorActionPreference = 'Stop'; " +
        "Expand-Archive -LiteralPath 'C:\\Users\\o''neil\\studio.zip' -DestinationPath 'C:\\Users\\o''neil\\stage' -Force",
    );
  });

  it("uses unzip off Windows", () => {
    expect(buildZipExtractCommand({ zipPath: "/tmp/studio.zip", destDir: "/tmp/stage", platformName: "linux" })).toEqual({
      program: "unzip",
      args: ["-o", "/tmp/studio.zip", "-d", "/tmp/stage"],
    });
  });

  it.runIf(platform() === "win32")(
    "extracts with Windows PowerShell's own Archive module when a parent shell put another one on the module path",
    async () => {
      const workDir = mkdtempSync(join(tmpdir(), "zip-archive-extract-"));
      createdDirs.push(workDir);
      const shadowModuleDir = join(workDir, "modules", "Microsoft.PowerShell.Archive");
      mkdirSync(shadowModuleDir, { recursive: true });
      writeFileSync(join(shadowModuleDir, "Microsoft.PowerShell.Archive.psm1"), SHADOW_ARCHIVE_MODULE_SOURCE);
      process.env.PSModulePath = `${join(workDir, "modules")};${originalPowerShellModulePath ?? ""}`;

      const signedRelease = JSON.parse(readFileSync(SIGNED_RELEASE_FIXTURE_PATH, "utf-8")) as { archiveBase64: string };
      const zipPath = join(workDir, "studio.zip");
      writeFileSync(zipPath, Buffer.from(signedRelease.archiveBase64, "base64"));
      const destDir = join(workDir, "stage");

      await extractZipArchive(zipPath, destDir);

      expect(readdirSync(destDir)).toEqual(expect.arrayContaining(["MuggleAI.exe", "muggle-ai-studio", "MuggleAI.app"]));
    },
    60_000,
  );
});
