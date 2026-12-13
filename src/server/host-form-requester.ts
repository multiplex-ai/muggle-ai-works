import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import type { RequestId } from "@modelcontextprotocol/sdk/types.js";

import type { HostFormActionEnum, HostFormRequester, IHostFormRequest } from "../../packages/mcps/src/index.js";

/**
 * Build the host form requester for one tool call: each form goes to the host as an MCP form elicitation tied to the
 * call, every text field required and non-empty.
 *
 * @param params.mcpServer - The server, which knows the client's capabilities and sends the elicitation.
 * @param params.relatedRequestId - The tool call the form belongs to.
 * @returns The requester, or undefined when the client did not declare form elicitation.
 */
export function createHostFormRequester(params: {
  mcpServer: Pick<Server, "getClientCapabilities" | "elicitInput">;
  relatedRequestId: RequestId | undefined;
}): HostFormRequester | undefined {
  if (!params.mcpServer.getClientCapabilities()?.elicitation?.form) return undefined;
  return async (hostForm: IHostFormRequest) => {
    const elicitResult = await params.mcpServer.elicitInput(
      {
        mode: "form",
        message: hostForm.message,
        requestedSchema: {
          type: "object",
          properties: Object.fromEntries(
            Object.entries(hostForm.textFields).map(([fieldName, textField]) => [
              fieldName,
              { type: "string", title: textField.title, description: textField.description, minLength: 1 },
            ]),
          ),
          required: Object.keys(hostForm.textFields),
        },
      },
      {
        timeout: hostForm.timeoutMs,
        signal: hostForm.abortSignal,
        relatedRequestId: params.relatedRequestId,
      },
    );
    const textValues = Object.fromEntries(
      Object.entries(elicitResult.content ?? {}).filter(
        (enteredField): enteredField is [string, string] => typeof enteredField[1] === "string",
      ),
    );
    return { action: elicitResult.action as HostFormActionEnum, textValues: textValues };
  };
}
