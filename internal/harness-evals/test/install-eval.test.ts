import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { findHostEntry, resolveHostConfigPath } from "../../../packages/mcps/src/shared/hosts/host-catalog.js";
import { installHostConfig, uninstallHostConfig } from "../../../packages/mcps/src/shared/hosts/host-config-writer.js";
import { HostConfigChange, HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { STANDALONE_SERVER_NAME_PATTERN } from "../src/constants.js";
import { findListedServers, readConfiguredServers } from "../src/install/config-servers.js";
import { SEEDED_TOML_COMMENT } from "../src/install/constants.js";
import { buildIsolatedEnvironment, runInstallEval } from "../src/install/install-eval.js";
import { renderInstallSummary } from "../src/install/report.js";
import { harnessCliInstallsForPlan, hostsOfPlanAtLevel } from "../src/runner/plan-hosts.js";
import { ConfigValidationMethod } from "../src/install/types.js";
import type { ICommandRequest, ICommandRun, IInstallEvalOptions, IInstallEvalRuntime } from "../src/install/types.js";
import { checkHostCommandChange, checkServerPresence } from "../src/install/verdict.js";
import { EvalLevel, EvalOutcome } from "../src/types.js";

const createdHomes: string[] = [];
const options: IInstallEvalOptions = { muggleCliPath: "bin/muggle.js", isHarnessCliRequired: false };

afterEach(() => {
  createdHomes.splice(0).forEach((isolatedHome) => rmSync(isolatedHome, { recursive: true, force: true }));
});

/** Plays `muggle host install|uninstall --json` in process, through the real writer. */
function runFakeMuggleHostCommand (commandRequest: ICommandRequest): ICommandRun {
  const [, , subcommand, , hostId] = commandRequest.args;
  const pathEnvironment = { homeDirectory: commandRequest.env.HOME!, platform: process.platform, env: commandRequest.env };
  const catalogEntry = findHostEntry(hostId)!;
  const hostResult = subcommand === "install" ? installHostConfig(catalogEntry, pathEnvironment) : uninstallHostConfig(catalogEntry, pathEnvironment);
  return { exitCode: 0, stdout: JSON.stringify([hostResult]), stderr: "" };
}

/** Plays a harness `mcp list`: one `✓ name: command` line per server its config holds. */
function runFakeHarnessListing (commandRequest: ICommandRequest, hostId: HostId): ICommandRun {
  const catalogEntry = findHostEntry(hostId)!;
  const configPath = resolveHostConfigPath(catalogEntry, { homeDirectory: commandRequest.env.HOME!, platform: process.platform, env: commandRequest.env })!;
  const configuredServers = readConfiguredServers(readFileSync(configPath, "utf-8"), catalogEntry.configFile!) ?? new Map();
  return { exitCode: 0, stdout: [...configuredServers.keys()].map((serverName) => `✓ ${serverName}: x (stdio)`).join("\n"), stderr: "" };
}

interface IFakeRuntimeOverrides {
  installedExecutables?: string[];
  harnessListing?: (commandRequest: ICommandRequest) => ICommandRun;
  muggleHostCommand?: (commandRequest: ICommandRequest) => ICommandRun;
}

function createFakeRuntime (hostId: HostId, overrides: IFakeRuntimeOverrides = {}): IInstallEvalRuntime {
  return {
    baseEnvironment: { PATH: "/usr/bin", VIBE_HOME: "/somewhere/else", GROK_HOME: "/somewhere/else" },
    platform: process.platform,
    runCommand: (commandRequest) => commandRequest.executable === process.execPath
      ? (overrides.muggleHostCommand ?? runFakeMuggleHostCommand)(commandRequest)
      : (overrides.harnessListing ?? ((listingRequest) => runFakeHarnessListing(listingRequest, hostId)))(commandRequest),
    isExecutableOnPath: (executable) => (overrides.installedExecutables ?? []).includes(executable),
    createIsolatedHome: () => {
      const isolatedHome = mkdtempSync(path.join(tmpdir(), "harness-install-eval-test-"));
      createdHomes.push(isolatedHome);
      return isolatedHome;
    },
    removeIsolatedHome: (isolatedHome) => rmSync(isolatedHome, { recursive: true, force: true }),
    readTextFile: (filePath) => (existsSync(filePath) ? readFileSync(filePath, "utf-8") : undefined),
    writeTextFile: (filePath, fileText) => {
      mkdirSync(path.dirname(filePath), { recursive: true });
      writeFileSync(filePath, fileText, "utf-8");
    },
  };
}

describe("runInstallEval", () => {
  it.each([HostId.MistralVibe, HostId.GrokBuild, HostId.Cursor, HostId.OpenCode, HostId.CopilotCli])(
    "passes %s by parsing the config when it has no harness CLI here",
    (hostId) => {
      const result = runInstallEval(hostId, options, createFakeRuntime(hostId));
      expect(result.checks.filter((check) => !check.isPassed)).toEqual([]);
      expect(result.outcome).toBe(EvalOutcome.Passed);
      expect(result.validationMethod).toBe(ConfigValidationMethod.ConfigParse);
    },
  );

  it("validates through the harness CLI when it is installed", () => {
    const result = runInstallEval(HostId.GeminiCli, options, createFakeRuntime(HostId.GeminiCli, { installedExecutables: ["gemini"] }));
    expect(result.outcome).toBe(EvalOutcome.Passed);
    expect(result.validationMethod).toBe(ConfigValidationMethod.HarnessCli);
    expect(result.note).toBeUndefined();
  });

  it("falls back to parsing, and says so, when the harness CLI is missing locally", () => {
    const result = runInstallEval(HostId.GeminiCli, options, createFakeRuntime(HostId.GeminiCli));
    expect(result.outcome).toBe(EvalOutcome.Passed);
    expect(result.validationMethod).toBe(ConfigValidationMethod.ConfigParse);
    expect(result.note).toMatch(/gemini is not installed .*fell back to parsing/);
  });

  it("fails when the harness CLI is required and missing", () => {
    const result = runInstallEval(HostId.GeminiCli, { ...options, isHarnessCliRequired: true }, createFakeRuntime(HostId.GeminiCli));
    expect(result.outcome).toBe(EvalOutcome.Failed);
    expect(result.checks[0].detail).toContain("npm install -g @google/gemini-cli@");
  });

  it("fails when the harness does not see Works after install", () => {
    const runtime = createFakeRuntime(HostId.GeminiCli, {
      installedExecutables: ["gemini"],
      harnessListing: () => ({ exitCode: 0, stdout: "✓ foreign-server: node --version (stdio)", stderr: "" }),
    });
    const result = runInstallEval(HostId.GeminiCli, options, runtime);
    expect(result.outcome).toBe(EvalOutcome.Failed);
    expect(result.checks.find((check) => !check.isPassed)?.detail).toBe(
      "missing muggle (harness CLI exit 0: ✓ foreign-server: node --version (stdio))",
    );
  });

  it("fails when a reinstall rewrites the file", () => {
    let installCount = 0;
    const runtime = createFakeRuntime(HostId.Cursor, {
      muggleHostCommand: (commandRequest) => {
        const commandRun = runFakeMuggleHostCommand(commandRequest);
        installCount += commandRequest.args[2] === "install" ? 1 : 0;
        if (installCount === 2 && commandRequest.args[2] === "install") {
          const configPath = path.join(commandRequest.env.HOME!, ".cursor", "mcp.json");
          writeFileSync(configPath, `${readFileSync(configPath, "utf-8")}\n`);
        }
        return commandRun;
      },
    });
    const result = runInstallEval(HostId.Cursor, options, runtime);
    expect(result.outcome).toBe(EvalOutcome.Failed);
    expect(result.checks.filter((check) => !check.isPassed).map((check) => check.description)).toEqual(["second install leaves the file byte-identical"]);
  });

  it("keeps the seeded TOML comment through install and uninstall", () => {
    let configTextAfterUninstall = "";
    const runtime = createFakeRuntime(HostId.MistralVibe, {
      muggleHostCommand: (commandRequest) => {
        const commandRun = runFakeMuggleHostCommand(commandRequest);
        configTextAfterUninstall = readFileSync(path.join(commandRequest.env.HOME!, ".vibe", "config.toml"), "utf-8");
        return commandRun;
      },
    });
    expect(runInstallEval(HostId.MistralVibe, options, runtime).outcome).toBe(EvalOutcome.Passed);
    expect(configTextAfterUninstall.startsWith(SEEDED_TOML_COMMENT)).toBe(true);
  });

  it("skips plugin-delivered and unknown hosts", () => {
    expect(runInstallEval(HostId.Codex, options, createFakeRuntime(HostId.Codex)).outcome).toBe(EvalOutcome.Skipped);
    expect(runInstallEval("vim", options, createFakeRuntime(HostId.Cursor)).outcome).toBe(EvalOutcome.Skipped);
  });
});

describe("buildIsolatedEnvironment", () => {
  it("points every home and config base at the isolated home and drops VIBE_HOME and GROK_HOME", () => {
    const isolatedEnvironment = buildIsolatedEnvironment({ PATH: "/bin", VIBE_HOME: "/v", GROK_HOME: "/g" }, "/iso");
    expect(isolatedEnvironment).toEqual({
      PATH: "/bin",
      HOME: "/iso",
      USERPROFILE: "/iso",
      XDG_CONFIG_HOME: path.join("/iso", ".config"),
      APPDATA: path.join("/iso", "AppData", "Roaming"),
    });
  });
});

describe("findListedServers", () => {
  it("finds names standing alone on a line, never inside a path or a longer name", () => {
    const listingOutput = [
      "Configured MCP servers:",
      "✓ foreign-server: node --version (stdio) - Connected",
      "  reading /tmp/muggle-harness-eval-1/.gemini/settings.json",
      "• muggle-two  stdio",
    ].join("\n");
    expect(findListedServers(listingOutput, ["muggle", "foreign-server"], STANDALONE_SERVER_NAME_PATTERN)).toEqual(["foreign-server"]);
    expect(findListedServers("    • muggle       muggle serve", ["muggle"], STANDALONE_SERVER_NAME_PATTERN)).toEqual(["muggle"]);
  });
});

describe("verdict checks", () => {
  it("fails a host command that printed no JSON", () => {
    const check = checkHostCommandChange("install", { exitCode: 1, stdout: "boom", stderr: "" }, "cursor", HostConfigChange.Added);
    expect(check.isPassed).toBe(false);
    expect(check.detail).toContain("no JSON result");
  });

  it("fails when the config cannot be read back", () => {
    expect(checkServerPresence("read", { serverNames: undefined }, ["muggle"], []).isPassed).toBe(false);
  });

  it("reports a server that should be gone", () => {
    expect(checkServerPresence("read", { serverNames: ["muggle", "foreign-server"] }, ["foreign-server"], ["muggle"]).detail).toBe("still lists muggle");
  });

  it("carries what the harness CLI printed when its listing disagrees", () => {
    const listingRun = { exitCode: 1, stdout: "", stderr: "error: not logged in" };
    const check = checkServerPresence("read", { serverNames: [], listingRun: listingRun }, ["muggle"], []);
    expect(check.isPassed).toBe(false);
    expect(check.detail).toBe("missing muggle (harness CLI exit 1: error: not logged in)");
  });
});

describe("plan hosts", () => {
  const plan = {
    isFullRun: false,
    entries: [
      { hostId: HostId.GeminiCli, level: EvalLevel.Install, reasons: ["x"] },
      { hostId: HostId.GeminiCli, level: EvalLevel.Use, reasons: ["x"] },
      { hostId: HostId.Cursor, level: EvalLevel.Install, reasons: ["x"] },
    ],
  };

  it("takes each harness at a level once", () => {
    expect(hostsOfPlanAtLevel(plan, EvalLevel.Install)).toEqual([HostId.GeminiCli, HostId.Cursor]);
    expect(hostsOfPlanAtLevel(plan, EvalLevel.Load)).toEqual([]);
  });

  it("installs only the CLIs the Install runs validate with", () => {
    expect(harnessCliInstallsForPlan(plan, EvalLevel.Install).map((cliInstall) => cliInstall.command)).toEqual([expect.stringContaining("@google/gemini-cli@")]);
  });

  it("installs the CLI a Use run drives, and none for a level the plan has no runs at", () => {
    expect(harnessCliInstallsForPlan(plan, EvalLevel.Use).map((cliInstall) => cliInstall.command)).toEqual([expect.stringContaining("@google/gemini-cli@")]);
    expect(harnessCliInstallsForPlan(plan, EvalLevel.Load)).toEqual([]);
  });
});

describe("renderInstallSummary", () => {
  it("lists each failed check under its harness", () => {
    const installSummary = renderInstallSummary([
      { hostId: "cursor", outcome: EvalOutcome.Failed, checks: [{ description: "first install adds Works", isPassed: false, detail: "got skipped" }] },
    ]);
    expect(installSummary).toContain("cursor: first install adds Works — got skipped");
  });
});
