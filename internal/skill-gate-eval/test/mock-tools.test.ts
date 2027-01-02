import { describe, it, expect } from "vitest";
import { z } from "zod";
import { DEFAULT_TEST_CASE_ANCESTORS } from "../src/constants.js";
import { mockToolSpecs } from "../src/mock-tools.js";
import type { Fixtures } from "../src/types.js";

const ANCESTORS_TOOL = "muggle-remote-test-case-ancestors-get";

function ancestorsReply(fixtures: Fixtures): unknown {
  return mockToolSpecs(fixtures).find((spec) => spec.name === ANCESTORS_TOOL)?.reply();
}

describe("the prerequisite-chain lookup a skill makes before a run", () => {
  // An orphan reads as "prerequisites unknown", which tells the skill not to run the case.
  it("answers that the case is a graph root with no prerequisites", () => {
    expect(ancestorsReply({})).toEqual({ testCaseId: "tc-stub", ancestors: [], orphan: false });
    expect(DEFAULT_TEST_CASE_ANCESTORS.orphan).toBe(false);
  });

  it("names the scenario's own test case", () => {
    expect(ancestorsReply({ testCase: { id: "tc-stub-1", title: "Successful signup" } })).toEqual({
      testCaseId: "tc-stub-1",
      ancestors: [],
      orphan: false,
    });
  });

  it("answers with the chain a scenario scripts", () => {
    const scripted = { testCaseId: "tc-2", ancestors: ["tc-1"], orphan: false };
    expect(ancestorsReply({ testCaseAncestors: scripted })).toEqual(scripted);
  });
});

describe("the project-setup mocks", () => {
  function replyOf(fixtures: Fixtures, toolName: string, toolArgs: Record<string, unknown>): unknown {
    return mockToolSpecs(fixtures).find((spec) => spec.name === toolName)?.reply(toolArgs);
  }

  it("lists a project's own use cases when the scenario keys them per project, and none for another project", () => {
    const fixtures: Fixtures = { useCasesByProject: { "proj-shop": { items: [{ id: "uc-1" }] } }, useCases: { items: [{ id: "uc-shared" }] } };
    expect(replyOf(fixtures, "muggle-remote-use-case-list", { projectId: "proj-shop" })).toEqual({ items: [{ id: "uc-1" }] });
    expect(replyOf(fixtures, "muggle-remote-use-case-list", { projectId: "proj-docs" })).toEqual({ items: [] });
  });

  it("keeps the shared use case list for scenarios that key none", () => {
    expect(replyOf({ useCases: { items: [{ id: "uc-shared" }] } }, "muggle-remote-use-case-list", { projectId: "proj-any" })).toEqual({
      items: [{ id: "uc-shared" }],
    });
  });

  it("echoes the created project's name and url", () => {
    expect(replyOf({}, "muggle-remote-project-create", { projectName: "New", url: "https://new.example.com" })).toEqual({
      id: "proj-created",
      name: "New",
      url: "https://new.example.com",
    });
  });

  it("starts a scan whose runtime id names the project, and completes it unless the scenario scripts that runtime", () => {
    const started = replyOf({}, "muggle-remote-workflow-start-website-scan", { projectId: "proj-docs" }) as { id: string };
    expect(started.id).toBe("wr-scan-proj-docs");
    expect(replyOf({}, "muggle-remote-workflow-get-website-scan-latest-run", { workflowRuntimeId: started.id })).toMatchObject({
      status: "COMPLETED",
    });
    const blocked = { status: "FAILED", scanOutcome: "blocked" };
    expect(
      replyOf({ websiteScanRunsByRuntime: { "wr-scan-proj-wiki": blocked } }, "muggle-remote-workflow-get-website-scan-latest-run", {
        workflowRuntimeId: "wr-scan-proj-wiki",
      }),
    ).toEqual(blocked);
  });

  it("advertises the args a preference gate decides, so a run can pass them", () => {
    const shapeKeysOf = (toolName: string): string[] =>
      Object.keys(mockToolSpecs({}).find((spec) => spec.name === toolName)?.shape ?? {});
    expect(shapeKeysOf("muggle-remote-auth-login")).toContain("forceNewSession");
    expect(shapeKeysOf("muggle-local-last-host-set")).toContain("host");
    expect(shapeKeysOf("muggle-local-last-project-set")).toContain("projectId");
    expect(shapeKeysOf("muggle-remote-test-script-list")).toContain("runEnvironmentType");
  });

  it("declares the args each project-setup reply reads, so the host delivers them", () => {
    const shapeKeysOf = (toolName: string): string[] =>
      Object.keys(mockToolSpecs({}).find((spec) => spec.name === toolName)?.shape ?? {});
    expect(shapeKeysOf("muggle-remote-use-case-list")).toContain("projectId");
    const useCaseListShape = mockToolSpecs({}).find((spec) => spec.name === "muggle-remote-use-case-list")?.shape ?? {};
    expect(z.object(useCaseListShape).safeParse({}).success).toBe(false);
    expect(shapeKeysOf("muggle-remote-project-create")).toEqual(expect.arrayContaining(["projectName", "url", "organizationId"]));
    expect(shapeKeysOf("muggle-remote-workflow-get-website-scan-latest-run")).toContain("workflowRuntimeId");
    expect(shapeKeysOf("muggle-remote-use-case-candidates-approve")).toContain("approvedCandidateIds");
  });
});
