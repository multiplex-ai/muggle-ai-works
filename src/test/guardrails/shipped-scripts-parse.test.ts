import { describe, it, expect } from "vitest";
import { execFileSync } from "child_process";
import { readdirSync } from "fs";
import { join } from "path";
import { REPO_ROOT } from "./support/constants.js";

// A bundle is committed, so a text merge of two branches that each rebuilt it can keep both sides' top-level
// declarations. Node then refuses to load the module and every hook that runs it fails. Nothing else in the suite
// loads the bundles on every platform, so this parses each one.
const pluginScriptsDir = join(REPO_ROOT, "plugin", "scripts");
const shippedModules = readdirSync(pluginScriptsDir).filter((fileName) => fileName.endsWith(".mjs"));

describe("shipped plugin script modules", () => {
  it("include the guardrails bundle", () => {
    expect(shippedModules).toContain("guardrails.mjs");
  });

  it.each(shippedModules)("%s parses", (fileName) => {
    expect(() =>
      execFileSync(process.execPath, ["--check", join(pluginScriptsDir, fileName)], { stdio: "pipe", windowsHide: true }),
    ).not.toThrow();
  });
});
