import { describe, expect, it } from "vitest";
import { skillDescription } from "../codex/support/skills.js";

describe("Muggle skill routing descriptions", () => {
  it("distinguishes a live service check from a request to restore service", () => {
    const status = skillDescription("muggle-status");
    const repair = skillDescription("muggle-repair");
    expect(status).toMatch(/live .*health check/i);
    expect(status).toMatch(/MCP.*backend.*login/i);
    expect(status).toMatch(/fix.*muggle-repair/i);
    expect(repair).toMatch(/diagnose and fix/i);
    expect(repair).toMatch(/MCP connection/i);
    expect(repair).toMatch(/muggle-status.*check alone/i);
  });

  it("advertises iOS uploads independently of the web diff and single-flow routes", () => {
    const test = skillDescription("muggle-test");
    expect(test).toMatch(/iOS.*upload.*\.app\.zip/i);
    expect(test).toMatch(/diff.*preview.*staging/i);
    expect(test).toMatch(/local web flow.*muggle-test-feature-local/i);
  });
});
