import { describe, expect, it } from "vitest";
import { renderRegister } from "../../../watch/register/render-register.js";
import { SessionHealth, type SessionRegister, type SessionRegisterEntry } from "../../../watch/register/types.js";
import { WorkSessionAgent } from "../../../watch/types.js";

const NOW_MS = Date.parse("2026-12-31T12:00:00Z");

function entryOf(name: string, health: SessionHealth, overrides: Partial<SessionRegisterEntry> = {}): SessionRegisterEntry {
  return {
    agent: WorkSessionAgent.Claude,
    sessionId: `${name}-0000-0000`,
    name: name,
    lastTurnAtMs: NOW_MS - 2 * 3_600_000,
    isInMemory: true,
    memoryBytes: 400 * 1024 ** 2,
    isRemoteControlLinked: true,
    watchers: [],
    isParked: false,
    health: health,
    healthReason: `why ${name}`,
    ...overrides,
  };
}

function registerOf(entries: SessionRegisterEntry[]): SessionRegister {
  return {
    entries: entries,
    dismissedAtTurnMs: {},
    accountUsage: [{ agent: WorkSessionAgent.Claude, accountId: "8318609f-19f2", windows: [{ name: "seven_day", usedPercent: 86, resetsAtMs: NOW_MS + 3 * 3_600_000 }], readAtMs: NOW_MS }],
  };
}

describe("renderRegister", () => {
  const entries = [
    entryOf("unk", SessionHealth.Unknown),
    entryOf("fin", SessionHealth.Finished),
    entryOf("wat", SessionHealth.Watching),
    entryOf("wor", SessionHealth.Working),
    entryOf("nee", SessionHealth.NeedsYou),
    entryOf("sla", SessionHealth.Slacking, { nextStep: "start Key Vault build" }),
    entryOf("lim", SessionHealth.AtLimit),
  ];

  it("lists what needs action first and folds finished sessions into the counts", () => {
    const text = renderRegister(registerOf(entries), NOW_MS, false);
    const positions = ["lim", "sla", "nee", "wor", "wat", "unk"].map((name) => text.indexOf(`why ${name}`));
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
    expect(positions.every((position) => position > 0)).toBe(true);
    expect(text).not.toContain("why fin");
    expect(text).toContain("1 finished");
    expect(text).toContain("start Key Vault build");
    expect(renderRegister(registerOf(entries), NOW_MS, true)).toContain("why fin");
  });

  it("prints unknown for a fact its harness does not record", () => {
    const text = renderRegister(registerOf([entryOf("cdx", SessionHealth.Unknown, { agent: WorkSessionAgent.Codex, isInMemory: undefined, memoryBytes: undefined, isRemoteControlLinked: undefined, lastTurnAtMs: undefined })]), NOW_MS, false);
    const row = text.split("\n").find((line) => line.includes("cdx")) ?? "";
    expect(row.match(/unknown/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it("shows each account's usage and reset", () => {
    expect(renderRegister(registerOf([]), NOW_MS, false)).toMatch(/claude\s+8318609f\s+seven_day 86% used, resets in 3h00m.*near its limit/);
  });

  it("counts sessions nobody has used yet apart from the unknown ones", () => {
    const text = renderRegister(registerOf([entryOf("empty", SessionHealth.Unknown, { lastTurnAtMs: undefined, declaredState: undefined, isInMemory: true })]), NOW_MS, false);
    expect(text).toContain("1 not started");
    expect(text).not.toContain("why empty");
  });

  it("offers parking only when a finished session has sat in memory for a day", () => {
    const idleSinceMs = NOW_MS - 25 * 3_600_000;
    const parkable = [1, 2].map((n) => entryOf(`f${n}`, SessionHealth.Finished, { shortId: `f${n}`, lastTurnAtMs: idleSinceMs, memoryBytes: 1024 ** 3 }));
    expect(renderRegister(registerOf([...entries, ...parkable]), NOW_MS, false)).toContain("2 finished sessions idle for a day hold 2.0 GB; `muggle watch park --finished` frees it");
    expect(renderRegister(registerOf(entries), NOW_MS, false)).not.toContain("muggle watch park");
  });
});
