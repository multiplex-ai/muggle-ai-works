import { describe, expect, it } from "vitest";
import { withoutQuotedLines } from "../../comment-body/commentBody.js";

describe("withoutQuotedLines", () => {
  it("drops every quote line, indented ones included, and keeps the author's own lines", () => {
    expect(withoutQuotedLines("> quoted\r\n  > nested\r\n\r\nmine\nalso mine")).toBe("\nmine\nalso mine");
  });

  it("keeps a `>` that does not open its line", () => {
    expect(withoutQuotedLines("a > b")).toBe("a > b");
  });
});
