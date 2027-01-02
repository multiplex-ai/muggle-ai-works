import type { FixtureJobFields } from "./types.js";

/** A Claude job record as `~/.claude/jobs/<id>/state.json` holds it. */
export function claudeJob(fields: FixtureJobFields): string {
  return JSON.stringify({
    state: fields.state,
    tempo: fields.tempo,
    detail: fields.detail,
    children: fields.pullRequests.map((href, index) => ({ id: String(index), href: href, kind: "pr" })),
    intent: fields.intent,
    name: fields.name,
    sessionId: fields.sessionId,
    createdAt: "@@AGO_600@@",
    updatedAt: `@@AGO_${fields.ageMinutes}@@`,
    bridgeOwnerAccountUuid: fields.account,
  });
}

/** A muggle-do slot's `state.md` with its task line. */
export function slotState(slug: string, task: string, extraLines: string[] = []): string {
  return [`# Session state`, ``, `**Slug:** ${slug}`, ...extraLines, ``, `## Pre-flight answers`, ``, `- Task: ${task}`, ``].join("\n");
}

/** A slot's `prs.json` holding one GitHub PR. */
export function prsJson(repo: string, prNumber: number, state: string): string {
  return JSON.stringify([{ repo: repo, provider: "github", number: prNumber, url: `https://github.com/${repo}/pull/${prNumber}`, head_sha: "0".repeat(40), state: state }]);
}

/** A ledger file from its declarations. */
export function ledger(lines: object[]): string {
  return lines.map((line) => JSON.stringify(line)).join("\n") + "\n";
}
