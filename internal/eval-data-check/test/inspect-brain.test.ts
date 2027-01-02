import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { inspectAgentSuites } from "../src/agent-suites.js";
import { inspectNeverBlockCases, inspectTasteSuites } from "../src/case-files.js";
import { inspectGateSuites } from "../src/gate-suites.js";
import { listBrainProblems } from "../src/inspect-brain.js";
import { inspectRoutingQueries } from "../src/routing-queries.js";

let brainDir: string;

beforeEach(() => {
  brainDir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-data-check-"));
});

afterEach(() => {
  fs.rmSync(brainDir, { recursive: true, force: true });
});

function writeBrainJson(relativePath: string, content: unknown): void {
  const filePath = path.join(brainDir, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(content));
}

describe("inspectAgentSuites", () => {
  const scenario = { name: "ready", prompt: "go", expect: { outputContains: ["READY"] } };
  const inspectAgentSuite = (suiteFields: object, scenarioFields: object): string[] => {
    writeBrainJson("eval/agent-gate-eval/scenarios/test-prepare-runner.json", {
      target: { kind: "agent", name: "test-prepare-runner" },
      scenarios: [{ ...scenario, ...scenarioFields }],
      ...suiteFields,
    });
    return inspectAgentSuites(brainDir);
  };

  it("passes a sound suite, comment keys included", () => {
    expect(inspectAgentSuite({ _comment: "why" }, {})).toEqual([]);
  });

  it.each([
    ["an expectation no harness reads", {}, { expect: { outputContains: ["READY"], outputContain: ["x"] } }, /"outputContain", so it would be ignored \(1 place, first at scenarios\[0\]\.expect\.outputContain\)/],
    ["an unknown field in the defaults", { defaults: { toolSet: "x" } }, {}, /"toolSet"/],
    ["an unknown field in a nested pattern", {}, { expect: { forbidToolAttempts: [{ anyOf: [{ tool: "Bash", argContains: "x", args: "y" }] }] } }, /"args"/],
    ["an unknown field in a named pattern", { patterns: { armed: { tool: "Bash", argContains: "x", args: "y" } } }, {}, /"args"/],
    ["a regex that does not compile", {}, { expect: { outputNotMatches: ["("] } }, /expect\.outputNotMatches: Invalid regular expression/],
    ["a preference that does not exist", {}, { preferences: { autoLogon: "always" } }, /"autoLogon", which is no preference/],
    ["a suite the loader rejects", { scenarios: [] }, {}, /non-empty scenarios list/],
    ["a target that does not exist", { target: { kind: "agent", name: "test-prepare-runner.gone" } }, {}, /must be named/],
  ])("reports %s", (_label, suiteFields, scenarioFields, message) => {
    expect(inspectAgentSuite(suiteFields, scenarioFields).join("\n")).toMatch(message);
  });

  it("reports a suite whose agent does not ship", () => {
    writeBrainJson("eval/agent-gate-eval/scenarios/gone.json", { target: { kind: "agent", name: "gone" }, scenarios: [scenario] });
    expect(inspectAgentSuites(brainDir).join("\n")).toMatch(/gone\.md/);
  });

  it("reports a required Read only where Codex runs the scenario and no Bash read would do", () => {
    const readPattern = { tool: "Read", argContains: "stage.md" };
    const bashPattern = { tool: "Bash", argContains: "stage.md" };
    expect(inspectAgentSuite({}, { expect: { requireToolAttempts: [readPattern] } }).join("\n")).toMatch(/also runs under Codex/);
    expect(inspectAgentSuite({}, { expect: { requireToolAttempts: [{ anyOf: [readPattern, bashPattern] }] } })).toEqual([]);
    expect(
      inspectAgentSuite({}, { expect: { requireToolAttempts: [readPattern] }, seed: { files: [{ path: "~/stage.md", content: "x" }] } }),
    ).toEqual([]);
  });
});

describe("inspectGateSuites", () => {
  const gateScenario = { name: "silent", preferences: { autoLogin: "always" }, userPrompt: "go", expect: { askQuestionForGate: false } };
  const inspectGate = (suiteFields: object): string[] => {
    writeBrainJson("eval/skill-gate-eval/fixtures/base.json", {});
    writeBrainJson("eval/skill-gate-eval/autoLogin/scenarios.json", {
      skill: "muggle-test",
      gate: "autoLogin",
      fixturesPath: "../fixtures/base.json",
      scenarios: [gateScenario],
      ...suiteFields,
    });
    return inspectGateSuites(brainDir);
  };

  it("passes a sound gate", () => {
    expect(inspectGate({})).toEqual([]);
  });

  it.each([
    ["a skill that does not ship", { skill: "muggle-gone" }, /muggle-gone, which is no skill/],
    ["fixtures that are missing", { fixturesPath: "../fixtures/gone.json" }, /ENOENT/],
    ["a repeated scenario name", { scenarios: [gateScenario, gateScenario] }, /"silent" repeats/],
    ["an expectation no harness reads", { scenarios: [{ ...gateScenario, expect: { askQuestionForGate: false, maxQuestion: 1 } }] }, /"maxQuestion"/],
  ])("reports %s", (_label, suiteFields, message) => {
    expect(inspectGate(suiteFields).join("\n")).toMatch(message);
  });
});

describe("inspectRoutingQueries", () => {
  it("reports a repeated query, a blank one, and a skill that does not ship", () => {
    writeBrainJson("eval/skill-routing-eval/eval-set.json", [
      { query: "log me in", expected_skill: "muggle-login", note: "" },
      { query: "Log me in ", expected_skill: "muggle-login", note: "" },
      { query: " ", expected_skill: "muggle-login", note: "" },
      { query: "write a poem", expected_skill: "none", note: "" },
      { query: "sign in", expected_skill: "muggle-signin", note: "" },
    ]);
    expect(inspectRoutingQueries(brainDir)).toEqual([
      '"Log me in " repeats',
      "query 3 has no text",
      '"sign in" expects muggle-signin, which is no skill',
    ]);
  });
});

describe("the families whose loaders hold the schema", () => {
  it("passes on what the loader rejects", () => {
    writeBrainJson("eval/never-block-eval/deterministic/broken.json", { id: "broken" });
    writeBrainJson("eval/taste-check-eval/scenarios/Cooking.json", { discipline: "Cooking", scenarios: [] });
    expect(inspectNeverBlockCases(brainDir).join("\n")).toMatch(/"pattern" must be a string/);
    expect(inspectTasteSuites(brainDir).join("\n")).toMatch(/unknown discipline "Cooking"/);
  });
});

describe("listBrainProblems", () => {
  it("fails every family of a checkout that holds no eval data", () => {
    const familyNames = listBrainProblems(brainDir).map((problem) => problem.split(":")[0]);
    expect(familyNames).toEqual(["agent-gate-eval", "skill-gate-eval", "skill-routing-eval", "never-block-eval", "taste-check-eval"]);
  });
});
