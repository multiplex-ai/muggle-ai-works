import { describe, expect, it } from "vitest";

import { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { resolveSkillGateHostId, skillGateHostRunnerFor } from "../src/hosts/registry.js";

describe("resolveSkillGateHostId", () => {
  it("runs in Claude Code when --host names no harness", () => {
    expect(resolveSkillGateHostId(undefined)).toBe(HostId.ClaudeCode);
  });

  it.each([HostId.ClaudeCode, HostId.Codex])("takes the catalog id %s", (hostId) => {
    expect(resolveSkillGateHostId(hostId)).toBe(hostId);
  });

  it.each(["claude", "cursor"])("rejects %s, naming the harnesses it runs", (hostArgument) => {
    expect(() => resolveSkillGateHostId(hostArgument)).toThrow(`--host must be one of claude-code, codex, got "${hostArgument}"`);
  });
});

describe("skillGateHostRunnerFor", () => {
  it("keeps each harness's results file apart, under the names CI reads", () => {
    expect(skillGateHostRunnerFor(HostId.ClaudeCode).resultsFileName).toBe("results.json");
    expect(skillGateHostRunnerFor(HostId.Codex).resultsFileName).toBe("results.codex.json");
  });

  it("honors a skill's model pin only where the harness runs per-skill models", () => {
    expect(skillGateHostRunnerFor(HostId.ClaudeCode).isSkillModelPinHonored).toBe(true);
    expect(skillGateHostRunnerFor(HostId.Codex).isSkillModelPinHonored).toBe(false);
  });

  it("refuses a harness the eval does not run", () => {
    expect(() => skillGateHostRunnerFor(HostId.Cursor)).toThrow("the skill-gate eval does not run in cursor");
  });
});
