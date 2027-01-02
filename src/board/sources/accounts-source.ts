import { readFileSync } from "fs";
import { optionalString } from "../../watch/field-parsers.js";
import { ACCOUNT_ID_LABEL_LENGTH, AGENT_PROVIDER_LABELS } from "../constants.js";
import type { BoardAccount, SessionEvidence } from "../types.js";

/** The claude.ai login Claude's global config names, by account id: the one login whose email is known locally. */
export function readClaudeAccountEmails(claudeGlobalConfigFile: string): Map<string, string> {
  const emails = new Map<string, string>();
  try {
    const config = JSON.parse(readFileSync(claudeGlobalConfigFile, "utf-8")) as { oauthAccount?: { accountUuid?: unknown; emailAddress?: unknown } };
    const accountId = optionalString(config.oauthAccount?.accountUuid);
    const email = optionalString(config.oauthAccount?.emailAddress);
    if (accountId !== undefined && email !== undefined) emails.set(accountId, email);
  } catch {
    return emails;
  }
  return emails;
}

/**
 * One account per login the sessions ran under, labelled by its email where
 * Claude's config knows it and by a short id otherwise.
 *
 * Output shape: `[{ id: "8318…", agent: "claude", label: "Claude · me@example.com" }, { id: "user-9f…", agent: "codex", label: "OpenAI · user-9f1a" }]`
 */
export function accountsOf(sessions: SessionEvidence[], claudeEmails: Map<string, string>): BoardAccount[] {
  const accountsById = new Map<string, BoardAccount>();
  for (const { session } of sessions) {
    if (session.accountId === undefined || accountsById.has(session.accountId)) continue;
    const name = claudeEmails.get(session.accountId) ?? session.accountId.slice(0, ACCOUNT_ID_LABEL_LENGTH);
    accountsById.set(session.accountId, { id: session.accountId, agent: session.agent, label: `${AGENT_PROVIDER_LABELS[session.agent]} · ${name}` });
  }
  return [...accountsById.values()].sort((first, second) => first.label.localeCompare(second.label));
}
