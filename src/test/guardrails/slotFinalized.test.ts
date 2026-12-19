import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { isSlotFinalized } from "../../guardrails/slotFinalized.js";

function slotWithResult(resultMarkdown: string | undefined): string {
  const slotPath = mkdtempSync(join(tmpdir(), "slot-finalized-"));
  if (resultMarkdown !== undefined) writeFileSync(join(slotPath, "result.md"), resultMarkdown);
  return slotPath;
}

describe("isSlotFinalized", () => {
  it.each([
    ["merged", "# Result — a\n\n**PR:** https://github.com/o/r/pull/1\n**Final state:** merged\n"],
    ["closed", "# Result — a\r\n\r\n**Final state:** closed\r\n"],
    ["a capitalized terminal state", "**Final state:** Merged\n"],
  ])("finalizes a result.md recording %s", (_label, resultMarkdown) => {
    expect(isSlotFinalized(slotWithResult(resultMarkdown))).toBe(true);
  });

  it.each([
    ["no result.md", undefined],
    ["a seeded result.md with no Final state", "# Result — a\n\n**PR:** https://github.com/o/r/pull/1\n"],
    ["a Final state of open", "**Final state:** open\n"],
    ["a Final state that only starts with a terminal word", "**Final state:** closedown\n"],
    ["a Final state mentioned mid-line", "The watcher writes **Final state:** merged later.\n"],
  ])("leaves the slot live on %s", (_label, resultMarkdown) => {
    expect(isSlotFinalized(slotWithResult(resultMarkdown))).toBe(false);
  });
});
