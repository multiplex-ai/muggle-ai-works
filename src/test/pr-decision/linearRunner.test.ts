import { beforeEach, describe, expect, it, vi } from "vitest";

const childProcessMock = vi.hoisted(() => ({ spawnSync: vi.fn() }));

vi.mock("child_process", () => childProcessMock);

import { LINEAR_API_KEY_ENV, LINEAR_REQUEST_SCRIPT } from "../../pr-decision/constants.js";
import { createLinearRunner } from "../../pr-decision/linearRunner.js";
import type { LinearResponse } from "../../pr-decision/types.js";

const API_KEY = "lin_api_SECRETKEY123";
const QUERY = "query DecisionIssue($id: String!) { issue(id: $id) { id identifier url } }";
const VARIABLES = { id: "ENG-123" };

interface ChildOutcome {
  status: number | null;
  stdout: string;
  error?: Error;
}

// Runs one request against a child that ends as `outcome`, returning the runner's answer.
function runWithChild(outcome: ChildOutcome): LinearResponse {
  childProcessMock.spawnSync.mockReturnValue({ stderr: "", ...outcome });
  const runLinear = createLinearRunner({ [LINEAR_API_KEY_ENV]: API_KEY, PATH: "/usr/bin" });
  if (runLinear === null) throw new Error("expected a runner");
  return runLinear(QUERY, VARIABLES);
}

describe("createLinearRunner", () => {
  beforeEach(() => {
    childProcessMock.spawnSync.mockReset();
  });

  it("is null without a key", () => {
    expect(createLinearRunner({ [LINEAR_API_KEY_ENV]: "" })).toBeNull();
    expect(createLinearRunner({})).toBeNull();
  });

  it("hands the key to the child only through its environment, never its arguments or stdin", () => {
    runWithChild({ status: 0, stdout: JSON.stringify({ data: { issue: null }, errorMessage: null }) });
    const [command, argv, options] = childProcessMock.spawnSync.mock.calls[0];
    expect(command).toBe(process.execPath);
    expect(argv).toEqual(["-e", LINEAR_REQUEST_SCRIPT]);
    expect(JSON.stringify(argv)).not.toContain(API_KEY);
    expect(options.input).toBe(JSON.stringify({ query: QUERY, variables: VARIABLES }));
    expect(options.input).not.toContain(API_KEY);
    expect(options.env[LINEAR_API_KEY_ENV]).toBe(API_KEY);
    expect(options.windowsHide).toBe(true);
  });

  it("returns the data the child printed", () => {
    const issue = { id: "i1", identifier: "ENG-123", url: "https://linear.app/acme/issue/ENG-123" };
    expect(runWithChild({ status: 0, stdout: JSON.stringify({ data: { issue: issue }, errorMessage: null }) })).toEqual({
      data: { issue: issue },
      errorMessage: null,
    });
  });

  it.each<[string, ChildOutcome, string]>([
    [
      "an error the child printed",
      { status: 0, stdout: JSON.stringify({ data: null, errorMessage: `Authentication failed for ${API_KEY}\nat line 2` }) },
      "Authentication failed for [redacted]",
    ],
    ["a nonzero exit", { status: 3, stdout: API_KEY }, "Linear request exited with status 3"],
    ["unreadable output", { status: 0, stdout: `not json ${API_KEY}` }, "Linear request printed an unreadable answer"],
    [
      "a child that did not run",
      { status: null, stdout: "", error: new Error(`spawn failed with ${API_KEY}\nstack`) },
      "Linear request did not run: spawn failed with [redacted]",
    ],
  ])("reports %s on one line with the key redacted", (_label, outcome, expectedMessage) => {
    const response = runWithChild(outcome);
    expect(response).toEqual({ data: null, errorMessage: expectedMessage });
    expect(JSON.stringify(response)).not.toContain(API_KEY);
  });
});
