import { describe, expect, it } from "vitest";

import { EMPTY_TASTE_PROFILE } from "../src/constants.js";
import { mergedMockToolSpecs, sequencedMockToolSpecs } from "../src/tools/sequenced-mock-mcp.js";
import { tasteMockToolSpecs } from "../src/tools/taste-mock-tools.js";

const firstPreferenceId = "tp_000000000001";
const secondPreferenceId = "tp_000000000002";

function journaledSignals(count: number): { kind: string; text: string; recordedAt: string }[] {
  return Array.from({ length: count }, (_, index) => ({
    kind: "ReviewComment",
    text: `comment ${index}`,
    recordedAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
  }));
}

function answer(fixtures: Record<string, unknown>, toolName: string, input: Record<string, unknown> = {}): unknown {
  return sequencedMockToolSpecs(fixtures).find((spec) => spec.name === toolName)!.reply(input);
}

describe("taste mock tools", () => {
  it("are served only to a scenario that declares a taste slot", () => {
    expect(tasteMockToolSpecs({ projects: {} })).toEqual([]);
    expect(mergedMockToolSpecs({}).some((spec) => spec.name.includes("taste-profile-set"))).toBe(false);
    expect(tasteMockToolSpecs({ tasteSignals: [] }).map((spec) => spec.name)).toEqual([
      "muggle-local-taste-profile-get",
      "muggle-local-taste-signal-list",
      "muggle-local-taste-profile-set",
      "muggle-local-taste-comparison-record",
      "muggle-remote-taste-profile-upload",
    ]);
  });

  it("page the journal back from the newest signal, as the real tool does", () => {
    const fixtures = { tasteSignals: journaledSignals(45) };

    const newestPage = answer(fixtures, "muggle-local-taste-signal-list", { limit: 40, offset: 0 }) as { count: number };
    const oldestPage = answer(fixtures, "muggle-local-taste-signal-list", { limit: 40, offset: 40 }) as {
      signals: { text: string }[];
    };

    expect(newestPage.count).toBe(40);
    expect(oldestPage.signals.map((signal) => signal.text)).toEqual([0, 1, 2, 3, 4].map((index) => `comment ${index}`));
  });

  it("read only the new signals under isNewOnly", () => {
    const journal = journaledSignals(3);
    const fixtures = { tasteSignals: journal, tasteNewSignals: journal.slice(2) };

    expect(answer(fixtures, "muggle-local-taste-signal-list", { isNewOnly: true })).toEqual({ count: 1, signals: journal.slice(2) });
    expect(answer(fixtures, "muggle-local-taste-signal-list")).toEqual({ count: 3, signals: journal });
  });

  it("return context entries only for the preferences asked for", () => {
    const fixtures = {
      tasteContextEntries: { user: { [firstPreferenceId]: { entry: "first" }, [secondPreferenceId]: { entry: "second" } } },
    };

    expect(answer(fixtures, "muggle-local-taste-profile-get")).toEqual(EMPTY_TASTE_PROFILE);
    expect(
      answer(fixtures, "muggle-local-taste-profile-get", { contextPreferenceIds: [secondPreferenceId] }),
    ).toMatchObject({ contextEntries: { user: { [secondPreferenceId]: { entry: "second" } } } });
  });

  it("answer successive writes from a sequenced slot, so a refusal can precede a success", () => {
    const specs = sequencedMockToolSpecs({ tasteProfileWrite: { sequence: [{ error: "WORDING" }, { convergences: [] }] } });
    const write = specs.find((spec) => spec.name === "muggle-local-taste-profile-set")!;

    expect([write.reply({}), write.reply({})]).toEqual([{ error: "WORDING" }, { convergences: [] }]);
  });
});
