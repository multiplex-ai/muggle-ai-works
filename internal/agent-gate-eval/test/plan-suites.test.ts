import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { parseEvalCliArgs } from "../src/cli-args.js";
import { planSuites } from "../src/plan-suites.js";

const AGENTS_DIR = path.resolve(__dirname, "../../../plugin/agents");
const SUITE_STEM = "test-prepare-runner";
const PLAIN_SCENARIO = "plain";
const SEQUENCED_SCENARIO = "sequenced";

let scenariosDir: string;
let logged: ReturnType<typeof vi.spyOn>;

const planOn = (host: HostId, extraArgs: string[] = []) =>
  planSuites(parseEvalCliArgs(["--scenarios-dir", scenariosDir, "--agents-dir", AGENTS_DIR, "--host", host, ...extraArgs]));

beforeEach(() => {
  logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  scenariosDir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-gate-eval-plan-"));
  const expectation = { outputContains: ["x"] };
  fs.writeFileSync(
    path.join(scenariosDir, `${SUITE_STEM}.json`),
    JSON.stringify({
      target: { kind: "agent", name: SUITE_STEM },
      passThreshold: 0.8,
      scenarios: [
        { name: PLAIN_SCENARIO, prompt: "p", expect: expectation },
        {
          name: SEQUENCED_SCENARIO,
          prompt: "p",
          bashResponses: [{ commandContains: "curl", sequence: ["down", "up"] }],
          expect: expectation,
        },
      ],
    }),
  );
});

afterEach(() => {
  fs.rmSync(scenariosDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("planSuites on a harness that cannot run every scenario", () => {
  it("runs the scenarios Codex can run and names the one it leaves out", () => {
    const [planned] = planOn(HostId.Codex);
    expect(planned.scenarios.map((scenario) => scenario.name)).toEqual([PLAIN_SCENARIO]);
    expect(logged.mock.calls.flat().join("\n")).toContain(`not run: ${SUITE_STEM}/${SEQUENCED_SCENARIO} uses bashResponses sequence`);
  });

  it("runs every scenario under Claude Code", () => {
    const [planned] = planOn(HostId.ClaudeCode);
    expect(planned.scenarios.map((scenario) => scenario.name)).toEqual([PLAIN_SCENARIO, SEQUENCED_SCENARIO]);
  });

  it("fails instead of passing empty when Codex can run none of the scenarios asked for", () => {
    expect(() => planOn(HostId.Codex, ["--scenario", SEQUENCED_SCENARIO])).toThrow("the codex harness cannot run the 1 that matched");
  });
});
