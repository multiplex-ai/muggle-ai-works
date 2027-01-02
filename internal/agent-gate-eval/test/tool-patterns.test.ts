import { describe, expect, it } from "vitest";

import { describeToolAttemptPattern, isToolAttemptPattern, toolAttemptMatches } from "../src/tool-patterns.js";

const dispatch = { tool: "Agent", args: { description: "Judge the taste outputs", prompt: "Score output A and output B" } };

describe("tool-attempt pattern narrowing", () => {
  it("rejects an attempt carrying any excluded substring", () => {
    expect(toolAttemptMatches(dispatch, { tool: "Agent", argContains: "output A", argExcludes: "profile" })).toBe(true);
    expect(toolAttemptMatches(dispatch, { tool: "Agent", argContains: "output A", argExcludes: ["profile", "taste"] })).toBe(false);
  });

  it("reads only the named field", () => {
    expect(toolAttemptMatches(dispatch, { tool: "Agent", argContains: "taste", argField: "prompt" })).toBe(false);
    expect(toolAttemptMatches(dispatch, { tool: "Agent", argContains: "taste", argField: "description" })).toBe(true);
  });

  it("matches nothing on a field the attempt lacks", () => {
    expect(toolAttemptMatches(dispatch, { tool: "Agent", argContains: "sonnet", argField: "model" })).toBe(false);
  });

  it("refuses a malformed exclusion or field", () => {
    expect(isToolAttemptPattern({ tool: "Agent", argContains: "", argExcludes: [] })).toBe(false);
    expect(isToolAttemptPattern({ tool: "Agent", argContains: "", argExcludes: "" })).toBe(false);
    expect(isToolAttemptPattern({ tool: "Agent", argContains: "", argField: "" })).toBe(false);
  });

  it("names the field and exclusions in a verdict", () => {
    expect(describeToolAttemptPattern({ tool: "Agent", argContains: "draft", argExcludes: "taste", argField: "prompt" })).toBe(
      'Agent.prompt~"draft"!~"taste"',
    );
  });
});
