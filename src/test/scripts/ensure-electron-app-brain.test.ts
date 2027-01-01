import { join } from "path";
import { describe, expect, it, vi } from "vitest";
import { isBashAvailable, makeWarmHookHome, runEnsureElectronAppHook, writeMuggleDataFile } from "./ensure-electron-app-hook-harness.js";

// Each case spawns bash plus a node child; contention on a shared runner takes seconds.
vi.setConfig({ testTimeout: 180_000 });

describe.skipIf(!isBashAvailable)("session start with a knowledge base", () => {
  it("names a connected one beside the other notes", () => {
    const home = makeWarmHookHome();
    writeMuggleDataFile(home, "notes/MUGGLE-BRAIN.json", {});
    writeMuggleDataFile(home, "brain.json", { version: 1, default: { kind: "folder", location: join(home, ".muggle-ai", "notes"), name: "Acme Notes" } });
    const context = runEnsureElectronAppHook(home);
    expect(context).toContain('knowledge base for this repository is "Acme Notes"');
    expect(context).toContain("Muggle Test Preferences");
  });

  it.each([
    ["none is connected", undefined],
    ["the setting is broken", "not a setting"],
  ])("says nothing when %s, and keeps the other notes", (_label, setting) => {
    const home = makeWarmHookHome();
    if (setting !== undefined) writeMuggleDataFile(home, "brain.json", setting);
    const context = runEnsureElectronAppHook(home);
    expect(context).not.toContain("knowledge base");
    expect(context).toContain("Muggle Test Preferences");
  });
});
