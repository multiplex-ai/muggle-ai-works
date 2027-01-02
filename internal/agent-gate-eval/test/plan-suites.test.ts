import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseEvalCliArgs } from "../src/cli-args.js";
import { planSuites } from "../src/plan-suites.js";

const skillsDir = path.resolve(__dirname, "../../../plugin/skills");
let dir: string;

function writeSuite(stem: string, cadences: (string | undefined)[]): void {
  fs.writeFileSync(path.join(dir, stem + ".json"), JSON.stringify({
    target: { kind: "skill", name: "muggle-do" },
    scenarios: cadences.map((cadence, index) => ({
      name: "case-" + index, cadence, prompt: "p", expect: { outputContains: ["x"] },
    })),
  }));
}

function plan(...args: string[]) {
  return planSuites(parseEvalCliArgs(["--scenarios-dir", dir, "--skills-dir", skillsDir, ...args]));
}

describe("suite cadence selection", () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-gate-plan-"));
    writeSuite("muggle-do.scheduled", ["nightly", "nightly"]);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("accepts a nightly-only PR selection and retains all cases at nightly or default cadence", () => {
    expect(plan("--suite", "muggle-do.scheduled", "--cadence", "pr")).toEqual([]);
    expect(plan("--cadence", "nightly")[0].scenarios).toHaveLength(2);
    expect(plan()[0].scenarios).toHaveLength(2);
  });

  it("runs every default and explicit PR case in a mixed selection", () => {
    writeSuite("muggle-do.mixed", [undefined, "nightly", "pr"]);
    const planned = plan("--cadence", "pr");
    expect(planned).toHaveLength(1);
    expect(planned[0].scenarios.map((scenario) => scenario.name)).toEqual(["case-0", "case-2"]);
  });

  it("still rejects unknown suites, unmatched filters and missing suites", () => {
    expect(() => plan("--cadence", "pr", "--suite", "typo")).toThrow(/No scenario file/);
    for (const filter of ["typo", "case-0"]) {
      expect(() => plan("--cadence", "pr", "--scenario", filter)).toThrow(/Nothing to run/);
    }
    fs.unlinkSync(path.join(dir, "muggle-do.scheduled.json"));
    expect(() => plan("--cadence", "pr")).toThrow(/Nothing to run/);
  });
});
