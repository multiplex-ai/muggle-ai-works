/**
 * The host form requester: offered only to a client that declared form elicitation, and sent as an elicitation tied to
 * the tool call with every text field required.
 */
import { describe, expect, it, vi } from "vitest";

import { HostFormActionEnum } from "../../../packages/mcps/src/index.js";
import { createHostFormRequester } from "../../server/host-form-requester.js";

function createServerDouble(clientCapabilities: Record<string, unknown> | undefined) {
  return {
    getClientCapabilities: vi.fn(() => clientCapabilities),
    elicitInput: vi.fn(async () => ({ action: "accept", content: { value: "482913", ignored: 7 } })),
  };
}

describe("createHostFormRequester", () => {
  it("offers no form to a client without form elicitation", () => {
    expect(createHostFormRequester({ mcpServer: createServerDouble(undefined) as never, relatedRequestId: 1 })).toBeUndefined();
    expect(createHostFormRequester({ mcpServer: createServerDouble({}) as never, relatedRequestId: 1 })).toBeUndefined();
  });

  it("sends the form as an elicitation tied to the call and returns the text values", async () => {
    const serverDouble = createServerDouble({ elicitation: { form: {} } });
    const requestHostForm = createHostFormRequester({ mcpServer: serverDouble as never, relatedRequestId: 42 });

    const hostFormReply = await requestHostForm?.({
      message: "Enter the code",
      textFields: { value: { title: "Answer", description: "What was sent to +1 ••• 0101" } },
      timeoutMs: 1_800_000,
    });

    expect(hostFormReply).toEqual({ action: HostFormActionEnum.Accept, textValues: { value: "482913" } });
    expect(serverDouble.elicitInput).toHaveBeenCalledWith(
      {
        mode: "form",
        message: "Enter the code",
        requestedSchema: {
          type: "object",
          properties: { value: { type: "string", title: "Answer", description: "What was sent to +1 ••• 0101", minLength: 1 } },
          required: ["value"],
        },
      },
      { timeout: 1_800_000, signal: undefined, relatedRequestId: 42 },
    );
  });
});
