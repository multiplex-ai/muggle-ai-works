/** Tests for the execute tools' userHandoverTimeoutSeconds input: an optional whole number of seconds, 60-1800. */

import { describe, expect, it } from "vitest";

import { ExecuteReplayInputSchema, ExecuteTestGenerationInputSchema } from "../mcp/local/contracts/project-schemas.js";

const TEST_CASE_ID = "11111111-1111-4111-8111-111111111111";
const PARENT_IDS = { projectId: "44444444-4444-4444-8444-444444444444", useCaseId: "55555555-5555-4555-8555-555555555555" };
const LOCAL_RUN_BASE = { localUrl: "http://localhost:3000", cwd: "C:/repo" };
const GENERATION_INPUT = {
  ...LOCAL_RUN_BASE,
  testCase: {
    ...PARENT_IDS,
    id: TEST_CASE_ID,
    title: "Sign in by phone",
    description: "Sign in with the seeded phone number",
    goal: "User reaches the home timeline",
    expectedResult: "Home timeline shown",
  },
};
const REPLAY_INPUT = {
  ...LOCAL_RUN_BASE,
  testCaseDescription: "Sign in with the seeded phone number",
  actionScript: [],
  testScript: {
    ...PARENT_IDS,
    id: "22222222-2222-4222-8222-222222222222",
    name: "Sign in by phone",
    testCaseId: TEST_CASE_ID,
    actionScriptId: "33333333-3333-4333-8333-333333333333",
  },
};

describe.each([
  ["ExecuteTestGenerationInputSchema", ExecuteTestGenerationInputSchema, GENERATION_INPUT],
  ["ExecuteReplayInputSchema", ExecuteReplayInputSchema, REPLAY_INPUT],
] as const)("%s userHandoverTimeoutSeconds", (_schemaName, inputSchema, validInput) => {
  it("accepts the bounds 60 and 1800", () => {
    expect(inputSchema.parse({ ...validInput, userHandoverTimeoutSeconds: 60 }).userHandoverTimeoutSeconds).toBe(60);
    expect(inputSchema.parse({ ...validInput, userHandoverTimeoutSeconds: 1800 }).userHandoverTimeoutSeconds).toBe(1800);
  });

  it("rejects 59, 1801 and a fraction", () => {
    expect(inputSchema.safeParse({ ...validInput, userHandoverTimeoutSeconds: 59 }).success).toBe(false);
    expect(inputSchema.safeParse({ ...validInput, userHandoverTimeoutSeconds: 1801 }).success).toBe(false);
    expect(inputSchema.safeParse({ ...validInput, userHandoverTimeoutSeconds: 90.5 }).success).toBe(false);
  });

  it("leaves it unset when the caller passes none", () => {
    expect(inputSchema.parse(validInput).userHandoverTimeoutSeconds).toBeUndefined();
  });

  it("describes it as the wait for the person, with Studio's default", () => {
    const description = inputSchema.shape.userHandoverTimeoutSeconds.description ?? "";
    expect(description).toContain("waits for the person at a handover step");
    expect(description).toContain("default 300");
  });
});
