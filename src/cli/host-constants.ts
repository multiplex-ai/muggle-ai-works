import { HostConfigChange } from "../../packages/mcps/src/shared/hosts/types.js";

/** How each config outcome reads in `muggle host install` / `uninstall` output. */
export const HOST_CONFIG_CHANGE_LABELS: Readonly<Record<HostConfigChange, string>> = {
  [HostConfigChange.Added]: "added",
  [HostConfigChange.Updated]: "updated",
  [HostConfigChange.Unchanged]: "already installed",
  [HostConfigChange.Removed]: "removed",
  [HostConfigChange.Absent]: "not installed",
  [HostConfigChange.SkippedInvalidConfig]: "skipped",
  [HostConfigChange.SkippedPluginDelivered]: "installs through its plugin system",
};

/** Printed when `muggle host install` finds no catalog harness on the machine. */
export const NO_HOST_DETECTED_MESSAGE = [
  "No supported coding harness detected.",
  "  Install into one by name:   muggle host install --host <id>   (ids: muggle host list)",
  "  Any other MCP client:       muggle host print",
].join("\n");

/** Markers around the Works block in a repository's AGENTS.md, so it can be found and replaced. */
export const AGENTS_MD_BLOCK_START = "<!-- muggle-works:start -->";
export const AGENTS_MD_BLOCK_END = "<!-- muggle-works:end -->";

/** The Works block for a repository's AGENTS.md: teaches any harness that reads it when and how to use Works. */
export const AGENTS_MD_WORKS_BLOCK = [
  AGENTS_MD_BLOCK_START,
  "## Muggle Works",
  "",
  "Muggle Works is installed as the `muggle` MCP server. Use it whenever you test, validate or verify a web app:",
  "it drives a real browser, records replayable tests and puts screenshots on the PR.",
  "",
  "- Before testing, call the `muggle-local-skill-get` tool with the skill that fits: `muggle-test` (validate your changes),",
  "  `muggle-test-feature-local` (one flow on localhost), `muggle-do` (build, test, open the PR) or",
  "  `muggle-pr-visual-walkthrough` (post results to a PR). Call it with no name to list every skill, and follow the one you pick.",
  "- Do not write Playwright, Cypress or Selenium code for acceptance tests; use the muggle tools.",
  AGENTS_MD_BLOCK_END,
].join("\n");
