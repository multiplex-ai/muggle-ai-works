import { describe, expect, it } from "vitest";

import { formatModelSourceCreditStopLine } from "../mcp/tools/local/model-source-credit-stop-line.js";
import { MODEL_SOURCE_CREDIT_STOP_LINE } from "../mcp/tools/local/studio-verdict-line-constants.js";
import { LlmSource } from "../shared/llm-source/llm-source-types.js";

const CREDIT_STOP_RESULT = { status: "insufficient_balance" };

describe("formatModelSourceCreditStopLine", () => {
  it("points at the model-source skill when a credit-sourced run stops for an empty balance", () => {
    const line = formatModelSourceCreditStopLine({
      studioReturnedResult: CREDIT_STOP_RESULT,
      llmSource: LlmSource.MuggleCredit,
    });

    expect(line).toBe(MODEL_SOURCE_CREDIT_STOP_LINE);
    expect(line).toContain("`/muggle:muggle-model-source`");
  });

  it("reads the verdict from the run summary when the result carries only that", () => {
    expect(
      formatModelSourceCreditStopLine({
        studioReturnedResult: { summaryStep: { structuredSummary: { status: "insufficient_balance" } } },
        llmSource: LlmSource.MuggleCredit,
      }),
    ).toBe(MODEL_SOURCE_CREDIT_STOP_LINE);
  });

  it("says nothing once the user has switched to their own source", () => {
    for (const ownSource of [LlmSource.AnthropicApiKey, LlmSource.LocalModel, LlmSource.ClaudeCode]) {
      expect(formatModelSourceCreditStopLine({ studioReturnedResult: CREDIT_STOP_RESULT, llmSource: ownSource })).toBe(
        "",
      );
    }
  });

  it("says nothing on any other verdict or on a result with none", () => {
    for (const studioReturnedResult of [{ status: "bug_detected" }, { status: "success" }, null, "not an object"]) {
      expect(
        formatModelSourceCreditStopLine({ studioReturnedResult: studioReturnedResult, llmSource: LlmSource.MuggleCredit }),
      ).toBe("");
    }
  });
});
