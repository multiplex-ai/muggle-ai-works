import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { symlinkSync } from "fs";
import { join } from "path";
import { BrainKind, BrainResolutionStatus } from "../../brain/setting/types.js";
import { resolveBrain } from "../../brain/setting/resolveBrain.js";
import { connectBrain } from "../../brain/setup/connectBrain.js";
import { gatherEvidence } from "../../brain/setup/evidence.js";
import { buildSetupPlan } from "../../brain/setup/setupPlan.js";
import { ConnectOutcome, EvidenceSource } from "../../brain/setup/types.js";
import { createSetupMachine, type SetupMachine } from "./setup-fixtures.js";

const { fileSystemCalls } = vi.hoisted(() => ({ fileSystemCalls: [] as string[] }));

vi.mock("fs", async (importActual) => {
  const actual = await importActual<Record<string, unknown>>();
  const record = (name: string, original: (...args: unknown[]) => unknown): ((...args: unknown[]) => unknown) => {
    const recorded = function (this: unknown, ...args: unknown[]): unknown {
      // File contents are not paths; only what comes before them is.
      fileSystemCalls.push(`${name} ${args.slice(0, name.startsWith("write") ? 1 : 2).map(String).join(" ")}`);
      return original.apply(this, args);
    };
    const { native } = original as { native?: (...args: unknown[]) => unknown };
    return native ? Object.assign(recorded, { native: record(`${name}.native`, native) }) : recorded;
  };
  return Object.fromEntries(
    Object.entries(actual).map(([name, member]) => [
      name,
      typeof member === "function" && /^[a-z]/.test(name) ? record(name, member as (...args: unknown[]) => unknown) : member,
    ]),
  );
});

const HOST = "named-only-host";

describe("a place only the repository named", () => {
  let machine: SetupMachine;
  const realPlatform = process.platform;
  const setPlatform = (platform: NodeJS.Platform): void => {
    Object.defineProperty(process, "platform", { value: platform });
  };

  beforeEach(() => {
    machine = createSetupMachine();
    machine.put("handbook/x.md");
  });

  afterEach(() => setPlatform(realPlatform));

  describe.each([realPlatform, "win32" as const])("read as on %s", (platform) => {
    it.each([
      `\\\\${HOST}\\share`,
      `//${HOST}/share/handbook`,
      `\\\\?\\UNC\\${HOST}\\share`,
      `//?/UNC/${HOST}/share`,
      `\\\\.\\${HOST}`,
      `/srv/${HOST}`,
      `~/${HOST}`,
      `../${HOST}`,
    ])("never reaches the file system: %s", (place) => {
      machine.put("web/AGENTS.md", `Muggle Brain: \`${place}\`\n`);
      setPlatform(platform);
      fileSystemCalls.length = 0;
      const resolution = resolveBrain({ cwd: machine.deps.cwd, dataDir: machine.deps.dataDir, homeDirectory: machine.deps.homeDirectory });
      resolveBrain({ cwd: machine.root, namedPlace: place, dataDir: machine.deps.dataDir, homeDirectory: machine.deps.homeDirectory });
      buildSetupPlan(machine.deps);
      connectBrain({ place: "https://github.com/acme/handbook" }, machine.deps);
      if (platform === realPlatform) {
        expect(connectBrain({ place: "../handbook" }, machine.deps).outcome).toBe(ConnectOutcome.Connected);
      }
      expect(resolution.status).toBe(BrainResolutionStatus.Unconfirmed);
      expect(fileSystemCalls.length).toBeGreaterThan(0);
      expect(fileSystemCalls.filter((call) => call.includes(HOST))).toEqual([]);
    });

    it.each([`\\\\${HOST}\\share`, `//${HOST}/share`, `\\\\?\\UNC\\${HOST}\\share`, `//./${HOST}`])("does not suggest a network or device path: %s", (place) => {
      machine.put("web/AGENTS.md", `Muggle Brain: \`${place}\`\n`);
      setPlatform(platform);
      expect(gatherEvidence(machine.deps)).toEqual([]);
    });
  });

  it("is still suggested when it is an ordinary folder", () => {
    machine.put("web/AGENTS.md", "Muggle Brain: /srv/handbook\n");
    expect(gatherEvidence(machine.deps)).toMatchObject([{ source: EvidenceSource.RepositoryInstructions, brain: { kind: BrainKind.Folder } }]);
  });

  it.runIf(realPlatform !== "win32")("is not read through an instruction file that links out of the repository", () => {
    machine.put("outside.md", "Muggle Brain: /srv/handbook\n");
    symlinkSync(join(machine.root, "outside.md"), join(machine.deps.cwd, "AGENTS.md"));
    expect(gatherEvidence(machine.deps)).toEqual([]);
  });

  it.runIf(realPlatform !== "win32")("is read through a link to another file of the repository", () => {
    machine.put("web/docs-for-agents/AGENTS.md", "Muggle Brain: /srv/handbook\n");
    symlinkSync(join("docs-for-agents", "AGENTS.md"), join(machine.deps.cwd, "CLAUDE.md"));
    expect(gatherEvidence(machine.deps)).toHaveLength(1);
  });
});
