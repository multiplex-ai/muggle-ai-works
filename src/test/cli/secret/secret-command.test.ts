import { afterEach, describe, expect, it, vi } from "vitest";

const { requestSecretEntry } = vi.hoisted(() => ({ requestSecretEntry: vi.fn() }));

vi.mock("../../../../packages/mcps/src/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../packages/mcps/src/index.js")>();
  return { ...actual, requestSecretEntry: requestSecretEntry };
});

import { parseSecretEntryFieldSpec, secretEnterCommand } from "../../../cli/secret/secret-command.js";

afterEach(() => {
  requestSecretEntry.mockReset();
  process.exitCode = undefined;
  vi.restoreAllMocks();
});

describe("parseSecretEntryFieldSpec", () => {
  it("reads the name, description and trailing flags, keeping colons inside the description", () => {
    expect(parseSecretEntryFieldSpec("devto_email=dev.to email")).toEqual({
      name: "devto_email",
      description: "dev.to email",
      isMasked: false,
      source: "typed",
    });
    expect(parseSecretEntryFieldSpec("devto_password=Password for https://dev.to:masked")).toEqual({
      name: "devto_password",
      description: "Password for https://dev.to",
      isMasked: true,
      source: "typed",
    });
    expect(parseSecretEntryFieldSpec("api_token=Token from .env:masked:file")).toMatchObject({
      isMasked: true,
      source: "file",
    });
  });

  it("rejects a spec without a name or description", () => {
    expect(() => parseSecretEntryFieldSpec("no-equals")).toThrow("<name>=<description>");
    expect(() => parseSecretEntryFieldSpec("name=:masked")).toThrow("needs a description");
  });
});

describe("secretEnterCommand", () => {
  it("passes the parsed request to requestSecretEntry and prints its metadata", async () => {
    requestSecretEntry.mockResolvedValue({ status: "created", destination: "safe", fields: [] });
    const printed = vi.spyOn(console, "log").mockImplementation(() => undefined);

    await secretEnterCommand({
      destination: "safe",
      purpose: "Keep it local",
      field: ["devto_password=dev.to password:masked"],
      timeout: "120",
    });

    expect(requestSecretEntry).toHaveBeenCalledWith({
      destination: "safe",
      projectId: undefined,
      purpose: "Keep it local",
      fields: [{ name: "devto_password", description: "dev.to password", isMasked: true, source: "typed" }],
      timeoutSeconds: 120,
    });
    expect(JSON.parse(String(printed.mock.calls[0][0]))).toEqual({ status: "created", destination: "safe", fields: [] });
    expect(process.exitCode).toBeUndefined();
  });

  it("refuses an unknown destination without opening anything", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await secretEnterCommand({ destination: "cloud", purpose: "p", field: ["a=b"] });
    expect(requestSecretEntry).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });
});
