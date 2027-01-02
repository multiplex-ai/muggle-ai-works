import { TurnRole, type NeutralTurn, type SessionHeader } from "../types.js";

function lastTurnText(turns: NeutralTurn[], role: TurnRole): string {
  return [...turns].reverse().find((turn) => turn.role === role)?.text ?? "(none)";
}

/** The full transcript as Markdown, one section per turn. */
export function buildTranscript(header: SessionHeader, turns: NeutralTurn[]): string {
  const sections = turns.map((turn) => `## ${turn.role === TurnRole.User ? "User" : "Assistant"}${turn.timestamp === null ? "" : ` — ${turn.timestamp}`}\n\n${turn.text}\n`);
  return [`# ${header.title || "Session"}`, "", `Harness: ${header.harness}`, "", ...sections].join("\n");
}

/**
 * The brief a Briefed session starts from: where the work came from, its project reference, the last request and
 * reply, and where the full transcript is. It says what it does not carry.
 */
export function buildBrief(header: SessionHeader, turns: NeutralTurn[], transcriptPath: string): string {
  const project = header.project;
  return [
    `# Continuing: ${header.title || "a session"}`,
    "",
    `This session continues work started in ${header.harness}${header.updatedAt === null ? "" : `, last active ${header.updatedAt}`}.`,
    "",
    "## Project",
    "",
    `- Repository: ${project.repositoryUrl ?? "unknown"}`,
    `- Branch: ${project.branch ?? "unknown"}`,
    `- Last commit: ${project.lastCommit ?? "unknown"}`,
    "",
    "Working files were not carried; read them from this checkout.",
    "",
    "## Last request",
    "",
    lastTurnText(turns, TurnRole.User),
    "",
    "## Last reply",
    "",
    lastTurnText(turns, TurnRole.Assistant),
    "",
    "## Full transcript",
    "",
    `${transcriptPath} holds all ${turns.length} turns. Tool calls appear there as text; reasoning, sub-agent runs and attachments were not carried.`,
    "",
  ].join("\n");
}
