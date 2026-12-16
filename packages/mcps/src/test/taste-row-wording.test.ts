/** Tests for the wording bar every written taste row meets. */

import { describe, expect, it } from "vitest";

import { countTasteRowWords, findSectionWordingFaults, findTasteRowWordingProblems } from "../shared/taste-profile/taste-row-wording.js";

describe("countTasteRowWords", () => {
  it("counts tokens with a letter or digit, so colons, plus signs and arrows are free", () => {
    expect(countTasteRowWords("heading + blank line before each section; no adjacent sections")).toBe(9);
    expect(countTasteRowWords("exported types: own file; never in logic file")).toBe(8);
    expect(countTasteRowWords("icon + text > icon only")).toBe(4);
  });
});

describe("findTasteRowWordingProblems", () => {
  it("passes the design's example rows", () => {
    expect(findTasteRowWordingProblems({ statement: "first sentence: reader gain", appliesWhen: "outreach email" })).toEqual([]);
    expect(findTasteRowWordingProblems({ statement: "customer email: CC sales", appliesWhen: "email to a customer" })).toEqual([]);
  });

  it("names a rule over 12 words, a scope over 8 and each vague term, as whole words only", () => {
    expect(
      findTasteRowWordingProblems({
        statement: "keep every dashboard table nice and clean with simple headers above each of its columns",
        appliesWhen: "any table on any page of the dashboard app",
      }),
    ).toEqual([
      "rule has 15 words, at most 12",
      "scope has 9 words, at most 8",
      'vague term "clean"',
      'vague term "nice"',
      'vague term "simple"',
    ]);
    expect(findTasteRowWordingProblems({ statement: "cleanup job: delete merged worktrees", appliesWhen: "post-merge cleanup" })).toEqual([]);
  });
});

describe("findSectionWordingFaults", () => {
  it("reports only the rows that miss the bar, with their section", () => {
    const writtenSection = {
      preferences: [
        { statement: "save: bottom-right", appliesWhen: "dialog footers" },
        { statement: "airy layout", appliesWhen: "landing page" },
      ],
      distilledAt: "2026-12-02T00:00:00.000Z",
    };

    expect(findSectionWordingFaults("p1", writtenSection)).toEqual([
      { sectionName: "p1", statement: "airy layout", problems: ['vague term "airy"'] },
    ]);
  });
});
