import { describe, expect, it } from "vitest";

import { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { agentGateHostRunnerFor, resolveAgentGateHostId } from "../src/hosts/registry.js";
import { suiteResultsFileName } from "../src/suite-report.js";
import { EvalTargetKind, type AgentScenario } from "../src/types.js";

describe("resolveAgentGateHostId", () => {
  it("runs in Claude Code when --host names no harness, and takes the catalog ids", () => {
    expect(resolveAgentGateHostId(undefined)).toBe(HostId.ClaudeCode);
    expect(resolveAgentGateHostId("codex")).toBe(HostId.Codex);
  });

  it("rejects a harness the eval does not run", () => {
    expect(() => resolveAgentGateHostId("gemini-cli")).toThrow('--host must be one of claude-code, codex, got "gemini-cli"');
  });
});

describe("agentGateHostRunnerFor", () => {
  it("runs skill targets only where the agent SDK runs them", () => {
    expect(agentGateHostRunnerFor(HostId.ClaudeCode).supportedTargetKinds).toEqual([EvalTargetKind.Agent, EvalTargetKind.Skill]);
    expect(agentGateHostRunnerFor(HostId.Codex).supportedTargetKinds).toEqual([EvalTargetKind.Agent]);
  });

  it("lets --model override a target's pin only in Claude Code", () => {
    expect(agentGateHostRunnerFor(HostId.ClaudeCode).isModelPinOverridable).toBe(true);
    expect(agentGateHostRunnerFor(HostId.Codex).isModelPinOverridable).toBe(false);
  });

  it("names the model each harness runs a rep on", () => {
    const pinnedDefinition = { kind: EvalTargetKind.Agent, name: "acceptance-tester", model: "claude-opus-5-5" } as never;
    expect(agentGateHostRunnerFor(HostId.ClaudeCode).describeModel(pinnedDefinition, "ignored")).toBe("claude-opus-5-5");
    expect(agentGateHostRunnerFor(HostId.Codex).describeModel(pinnedDefinition, undefined)).toBe("codex default");
    expect(agentGateHostRunnerFor(HostId.Codex).describeModel(pinnedDefinition, "gpt-5.5")).toBe("gpt-5.5");
  });

  it("finds nothing Claude Code cannot run, and defers to the Codex harness for Codex", () => {
    const runScenario: AgentScenario = {
      name: "s", prompt: "Inspect changes", bashResponses: [{ commandContains: "git diff", run: "git diff" }], expect: {},
    };
    expect(agentGateHostRunnerFor(HostId.ClaudeCode).unsupportedScenarioFeatures(runScenario)).toEqual([]);
    expect(agentGateHostRunnerFor(HostId.Codex).unsupportedScenarioFeatures(runScenario)).toEqual(["bashResponses run"]);
  });
});

describe("suiteResultsFileName", () => {
  it("keeps each harness's results apart, under the names CI reads", () => {
    expect(suiteResultsFileName("muggle-do.handoff", HostId.ClaudeCode)).toBe("muggle-do.handoff.results.json");
    expect(suiteResultsFileName("acceptance-tester", HostId.Codex)).toBe("acceptance-tester.codex.results.json");
  });
});
