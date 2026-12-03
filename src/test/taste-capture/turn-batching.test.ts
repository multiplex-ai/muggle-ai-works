import { describe, expect, it } from "vitest";
import { selectDueBatch } from "../../taste-capture/turn-batching.js";
import type { ChatTurn } from "../../taste-capture/types.js";

const NOW_MS = Date.parse("2026-12-01T12:00:00.000Z");

function turnAged(minutesAgo: number, lineStartOffset: number): ChatTurn {
  return { said: "no", context: "", recordedAt: new Date(NOW_MS - minutesAgo * 60_000).toISOString(), lineStartOffset: lineStartOffset };
}

describe("selectDueBatch", () => {
  it("moves past content with no turn", () => {
    expect(selectDueBatch([], 900, NOW_MS)).toEqual({ turns: [], nextOffset: 900 });
  });

  it("holds the position at the first turn while the session is still busy", () => {
    expect(selectDueBatch([turnAged(30, 100), turnAged(9, 500)], 900, NOW_MS)).toEqual({ turns: [], nextOffset: 100 });
  });

  it("sends once the newest turn has been quiet for ten minutes", () => {
    const turns = [turnAged(30, 100), turnAged(10, 500)];

    expect(selectDueBatch(turns, 900, NOW_MS)).toEqual({ turns: turns, nextOffset: 900 });
  });

  it("sends once the oldest turn is two hours old, however busy the session is", () => {
    const turns = [turnAged(120, 100), turnAged(1, 500)];

    expect(selectDueBatch(turns, 900, NOW_MS)).toEqual({ turns: turns, nextOffset: 900 });
  });

  it("sends at most twenty turns and resumes at the next one", () => {
    const turns = Array.from({ length: 25 }, (_unused, index) => turnAged(60, index * 10));

    const batch = selectDueBatch(turns, 900, NOW_MS);

    expect(batch.turns).toHaveLength(20);
    expect(batch.nextOffset).toBe(200);
  });

  it("never splits the turns of one line across two calls", () => {
    const turns = Array.from({ length: 22 }, (_unused, index) => turnAged(60, index < 18 ? index * 10 : 500));

    const batch = selectDueBatch(turns, 900, NOW_MS);

    expect(batch.turns).toHaveLength(18);
    expect(batch.nextOffset).toBe(500);
  });
});
